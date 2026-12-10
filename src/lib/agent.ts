import { TOOL_DEFINITIONS, executeTool, parseToolCallsFromMessage, parseXmlToolCalls, type ToolCall, type ToolResult } from './tools';
import { xoderSystemPrompt } from '../config/systemPrompt';

export type AgentMessage =
  | { role: 'user'; content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> }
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
  mode?: 'build' | 'plan' | 'ask' | 'debug' | 'review' | 'explain';
  reasoning?: 'xhigh' | 'high' | 'medium' | 'low' | 'minimal';
}

async function chatCompletion(
  s: AgentSettings,
  messages: AgentMessage[],
  signal: AbortSignal,
  useTools: boolean,
  allowedToolNames: string[]
): Promise<{ content: string; tool_calls?: any[]; finish_reason?: string }> {
  const body: any = {
    model: s.model,
    messages,
    stream: false,
    temperature: 0.1,
    ...(s.reasoning ? { reasoning: { effort: s.reasoning } } : {}),
  };
  if (useTools) {
    body.tools = TOOL_DEFINITIONS.filter((tool) => allowedToolNames.includes(tool.function.name));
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
      temperature: 0.2,
      ...(s.reasoning ? { reasoning: { effort: s.reasoning } } : {}),
    }),
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${detail.slice(0, 300)}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let full = '';
  const consumeLine = (line: string) => {
    const t = line.trim();
    if (!t.startsWith('data:')) return;
    const d = t.slice(5).trim();
    if (!d || d === '[DONE]') return;
    try {
      const tok = JSON.parse(d).choices?.[0]?.delta?.content;
      if (typeof tok === 'string' && tok) {
        full += tok;
        onToken(tok);
      }
    } catch { /* Ignore incomplete or non-content SSE frames. */ }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) consumeLine(line);
  }
  buf += dec.decode();
  if (buf.trim()) consumeLine(buf);
  return full;
}

export async function runAgent(opts: {
  settings: AgentSettings;
  userMessage: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  history: AgentMessage[];
  cwd: string;
  setCwd: (p: string) => void;
  signal: AbortSignal;
  onEvent: (e: AgentEvent) => void;
  approveTool?: (call: ToolCall) => Promise<boolean>;
}): Promise<AgentMessage[]> {
  const { settings, userMessage, history, cwd, setCwd, signal, onEvent, approveTool } = opts;
  const mode = settings.mode || 'build';
  const allowedToolNames = mode === 'build'
    ? ['list_dir', 'read_file', 'write_file', 'create_folder', 'delete_path', 'rename_path', 'run_command', 'get_cwd', 'set_cwd']
    : mode === 'debug'
      ? ['list_dir', 'read_file', 'write_file', 'run_command', 'get_cwd']
      : mode === 'review'
        ? ['list_dir', 'read_file', 'get_cwd']
        : [];
  const toolsEnabled = mode === 'build' || mode === 'debug' || mode === 'review';
  const modeInstructions: Record<NonNullable<AgentSettings['mode']>, string> = {
    build: 'MODE: BUILD. Implement the requested changes using the available tools. Verify important results. Inspect before acting; never guess commands, paths, flags, package managers, or project scripts. Run one command at a time and check its exit code. Avoid destructive or system-level commands unless the user explicitly requested the exact action.',
    plan: 'MODE: PLAN. Produce a concrete implementation plan only. Do not call tools, execute commands, or modify files.',
    ask: 'MODE: ASK. Answer the question directly. Do not call tools, execute commands, or modify files.',
    debug: 'MODE: DEBUG. ONLY investigate, reproduce, diagnose, and fix the reported bug. Inspect relevant files, run focused diagnostic/test commands, and make the smallest necessary code edits. Do not add unrelated features, restructure unrelated code, create folders, delete or move files, or change the workspace directory. Verify the fix with a relevant test or command. Never guess paths or commands.',
    review: 'MODE: REVIEW (READ-ONLY). Inspect source files and report bugs, risks, and improvements. Never modify, delete, rename, or execute anything.',
    explain: 'MODE: EXPLAIN. Explain the requested code or concept clearly. Do not call tools, execute commands, or modify files.',
  };

  let currentCwd = cwd;
  const updateCwd = (next: string) => {
    currentCwd = next;
    setCwd(next);
  };

  const messages: AgentMessage[] = [
    {
      role: 'system',
      content: xoderSystemPrompt + `\n\nCurrent workspace: ${currentCwd}\n${modeInstructions[mode]}\nTool access for this message: ${toolsEnabled ? allowedToolNames.join(', ') : 'disabled'}. The selected mode rules override any conflicting general instruction above.\n\nCLARIFYING CHOICES: Be curious. If an important requirement is missing and choosing incorrectly would materially change the result, pause and ask one focused question. When the user can choose among a few genuinely different approaches, ask one concise question and include 2–5 useful options using exactly this machine-readable block: <xoder-options>{\"question\":\"Your question\",\"options\":[{\"label\":\"Option name\",\"description\":\"Short explanation\",\"value\":\"Exact answer to use\"}]}</xoder-options>. Do not use it for ordinary questions or when a sensible default is obvious. Never invent options that are not relevant. The user must be able to select an option in the chat UI; do not merely print a fake-looking choice list. Keep each option short and explain its trade-off. Never ask questions just to appear curious.`,
    },
    ...history,
    { role: 'user', content: userMessage },
  ];

  let rounds = 0;
  const maxRounds = Math.min(40, Math.max(1, Math.floor(Number(settings.maxToolRounds) || 15)));

  while (rounds < maxRounds) {
    if (signal.aborted) break;
    rounds++;
    onEvent({ type: 'status', text: rounds === 1 ? 'Thinking…' : `Working (step ${rounds})…` });

    let response;
    try {
      if (!toolsEnabled) {
        // Stream ordinary answers immediately instead of waiting for the full response.
        const streamed = await streamText(
          settings,
          messages,
          (token) => onEvent({ type: 'text', text: token }),
          signal
        );
        response = { content: streamed, tool_calls: undefined };
      } else {
        response = await chatCompletion(settings, messages, signal, toolsEnabled, allowedToolNames);
      }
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
              content: toolsEnabled
                ? 'If you need a tool, use only these allowed tool names: ' + allowedToolNames.join(', ') + '. Output exactly:\\n<tool_call>\\n<name>TOOL_NAME</name>\\n<arguments>{"key":"value"}</arguments>\\n</tool_call>. Do not invent other tool names.'
                : 'Tool use is disabled for this mode. Answer directly without tool calls.',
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

    // Keep attempted calls so the executor can explicitly reject any tool outside this mode's allowlist.

    if (!toolCalls.length && response.content && toolsEnabled) {
      toolCalls = parseXmlToolCalls(response.content).filter((call) => allowedToolNames.includes(call.name));
    }

    if (response.content && !toolCalls.length) {
      // Non-tool modes already emitted each token as it arrived.
      if (toolsEnabled) onEvent({ type: 'text', text: response.content });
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
      tool_calls: toolCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: JSON.stringify(c.args) },
      })),
    });

    // Run independent read-only operations together to avoid serial IPC round trips.
    // Mutating operations and shell commands stay ordered for predictable workspace state.
    let toolIndex = 0;
    while (toolIndex < toolCalls.length) {
      if (signal.aborted) break;
      const first = toolCalls[toolIndex];
      const isReadOnly = (call: ToolCall) =>
        call.name === 'list_dir' || call.name === 'read_file' || call.name === 'get_cwd';

      if (isReadOnly(first) && settings.autoApprove) {
        const batch: ToolCall[] = [];
        while (toolIndex < toolCalls.length && batch.length < 4 && isReadOnly(toolCalls[toolIndex])) {
          batch.push(toolCalls[toolIndex++]);
        }
        for (const call of batch) onEvent({ type: 'tool_start', tool: call });
        const results = await Promise.all(batch.map((call) =>
          executeTool(call, currentCwd, updateCwd, signal, settings.shell || 'cmd',
            (output) => onEvent({ type: 'tool_output', tool: call, output }))
        ));
        for (let i = 0; i < batch.length; i++) {
          const call = batch[i];
          const result = results[i];
          onEvent({ type: 'tool_end', tool: call, result });
          messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: result.output });
        }
        continue;
      }

      const call = toolCalls[toolIndex++];
      if (!allowedToolNames.includes(call.name)) {
        const denied: ToolResult = { id: call.id, name: call.name, ok: false, output: 'This tool is not permitted in the selected mode.' };
        onEvent({ type: 'tool_end', tool: call, result: denied });
        messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: denied.output });
        continue;
      }

      if (!settings.autoApprove) {
        const ok = approveTool ? await approveTool(call) : false;
        if (!ok) {
          const denied: ToolResult = { id: call.id, name: call.name, ok: false, output: 'User denied this tool call.' };
          onEvent({ type: 'tool_end', tool: call, result: denied });
          messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: denied.output });
          continue;
        }
      }

      onEvent({ type: 'tool_start', tool: call });
      const result = await executeTool(call, currentCwd, updateCwd, signal, settings.shell || 'cmd',
        (output) => onEvent({ type: 'tool_output', tool: call, output }));
      onEvent({ type: 'tool_end', tool: call, result });
      messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: result.output });
    }
  }

  onEvent({ type: 'done' });
  return messages.filter((m) => m.role !== 'system');
}
