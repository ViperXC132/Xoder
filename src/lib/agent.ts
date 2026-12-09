import { TOOL_DEFINITIONS, executeTool, parseToolCallsFromMessage, parseXmlToolCalls, type ToolCall, type ToolResult } from './tools';
import { xoderSystemPrompt } from '../config/systemPrompt';

export type AgentMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: any[] }
  | { role: 'tool'; tool_call_id: string; content: string; name?: string }
  | { role: 'system'; content: string };

export interface AgentEvent {
  type: 'text' | 'tool_start' | 'tool_output' | 'tool_end' | 'error' | 'done' | 'status';
  text?: string;
  tool?: ToolCall;
  result?: ToolResult;
  output?: string;
  error?: string;
}

export interface AgentSettings {
  key: string;
  base: string;
  model: string;
  autoApprove: boolean;
  maxToolRounds: number;
  shell?: 'cmd' | 'pwsh';
}

async function chatCompletion(
  s: AgentSettings,
  messages: AgentMessage[],
  signal: AbortSignal,
  useTools: boolean
): Promise<{ content: string; tool_calls?: any[]; finish_reason?: string }> {
  const body: any = {
    model: s.model,
    messages,
    stream: false,
    temperature: 0.3,
  };
  if (useTools) {
    body.tools = TOOL_DEFINITIONS;
    body.tool_choice = 'auto';
  }

  const res = await fetch(`${s.base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${s.key}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${t.slice(0, 300)}`);
  }

  const data = await res.json();
  const choice = data.choices?.[0];
  const msg = choice?.message || {};
  return {
    content: msg.content || '',
    tool_calls: msg.tool_calls,
    finish_reason: choice?.finish_reason,
  };
}

/** Streaming text-only (for display while thinking without tools mid-stream) */
export async function streamText(
  s: AgentSettings,
  messages: AgentMessage[],
  onToken: (t: string) => void,
  signal: AbortSignal
): Promise<string> {
  const res = await fetch(`${s.base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${s.key}`,
    },
    body: JSON.stringify({
      model: s.model,
      messages,
      stream: true,
      temperature: 0.4,
    }),
  });
  if (!res.ok || !res.body) throw new Error(`API ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const d = t.slice(5).trim();
      if (d === '[DONE]') continue;
      try {
        const tok = JSON.parse(d).choices?.[0]?.delta?.content;
        if (tok) {
          full += tok;
          onToken(tok);
        }
      } catch { /* */ }
    }
  }
  return full;
}

export async function runAgent(opts: {
  settings: AgentSettings;
  userMessage: string;
  history: AgentMessage[];
  cwd: string;
  setCwd: (p: string) => void;
  signal: AbortSignal;
  onEvent: (e: AgentEvent) => void;
  approveTool?: (call: ToolCall) => Promise<boolean>;
}): Promise<AgentMessage[]> {
  const { settings, userMessage, history, cwd, setCwd, signal, onEvent, approveTool } = opts;

  let currentCwd = cwd;
  const updateCwd = (next: string) => {
    currentCwd = next;
    setCwd(next);
  };

  const messages: AgentMessage[] = [
    {
      role: 'system',
      content: xoderSystemPrompt + `\n\nCurrent workspace: ${currentCwd}\nYou have tools. Use them to create files, run commands, and build software. Prefer write_file + run_command over just describing code. Always act.`,
    },
    ...history,
    { role: 'user', content: userMessage },
  ];

  let rounds = 0;
  const maxRounds = settings.maxToolRounds || 15;

  while (rounds < maxRounds) {
    if (signal.aborted) break;
    rounds++;
    onEvent({ type: 'status', text: rounds === 1 ? 'Thinking…' : `Working (step ${rounds})…` });

    let response;
    try {
      response = await chatCompletion(settings, messages, signal, true);
    } catch (e) {
      if (signal.aborted) break;
      // Fallback: try without tools (XML mode). Buffer the response so raw tool XML never leaks into chat.
      try {
        onEvent({ type: 'status', text: 'Retrying without native tools…' });
        const text = await streamText(
          settings,
          [
            ...messages,
            {
              role: 'system',
              content:
                'If you need to use a tool, output exactly:\n<tool_call>\n<name>TOOL_NAME</name>\n<arguments>{"key":"value"}</arguments>\n</tool_call>\nYou may output multiple tool_call blocks. After tools run you will get results.',
            },
          ],
          () => {},
          signal
        );
        response = { content: text, tool_calls: undefined };
      } catch (e2) {
        if (!signal.aborted) onEvent({ type: 'error', error: (e2 as Error).message });
        break;
      }
    }

    let toolCalls: ToolCall[] = parseToolCallsFromMessage({
      tool_calls: response.tool_calls,
    });

    if (!toolCalls.length && response.content) {
      toolCalls = parseXmlToolCalls(response.content);
    }

    if (response.content && !toolCalls.length) {
      onEvent({ type: 'text', text: response.content });
    } else if (response.content && toolCalls.length) {
      // strip xml from visible text
      const clean = response.content.replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '').trim();
      if (clean) onEvent({ type: 'text', text: clean });
    }

    if (!toolCalls.length) {
      messages.push({ role: 'assistant', content: response.content || '' });
      break;
    }

    // Assistant message with tool calls
    messages.push({
      role: 'assistant',
      content: response.content || '',
      tool_calls: response.tool_calls || toolCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: JSON.stringify(c.args) },
      })),
    });

    for (const call of toolCalls) {
      if (signal.aborted) break;

      if (!settings.autoApprove && approveTool) {
        const ok = await approveTool(call);
        if (!ok) {
          const denied: ToolResult = {
            id: call.id,
            name: call.name,
            ok: false,
            output: 'User denied this tool call.',
          };
          onEvent({ type: 'tool_end', tool: call, result: denied });
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.name,
            content: denied.output,
          });
          continue;
        }
      }

      onEvent({ type: 'tool_start', tool: call });
      const result = await executeTool(call, currentCwd, updateCwd, signal, settings.shell || 'cmd', (output) => onEvent({ type: 'tool_output', tool: call, output }));
      onEvent({ type: 'tool_end', tool: call, result });
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.name,
        content: result.output,
      });
    }
  }

  onEvent({ type: 'done' });
  return messages.filter((m) => m.role !== 'system');
}
