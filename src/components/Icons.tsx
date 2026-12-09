import { memo, type SVGProps } from 'react';

/** Shared attributes: no focus ring, no a11y noise in icon-only buttons */
const base: SVGProps<SVGSVGElement> = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: 'false',
};

function Svg({
  size = 18,
  className,
  children,
  fill,
}: {
  size?: number;
  className?: string;
  children: React.ReactNode;
  fill?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...base}
      fill={fill ?? base.fill}
    >
      {children}
    </svg>
  );
}

export const IconChat = memo(function IconChat({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M4 6a2 2 0 012-2h12a2 2 0 012 2v9a2 2 0 01-2 2H9l-5 3v-3H6a2 2 0 01-2-2z" />
    </Svg>
  );
});

export const IconFiles = memo(function IconFiles({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
    </Svg>
  );
});

export const IconBrowser = memo(function IconBrowser({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 3 4 6 4 9s-1.5 6-4 9M12 3c-2.5 3-4 6-4 9s1.5 6 4 9" />
    </Svg>
  );
});

export const IconSkills = memo(function IconSkills({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M4 5.5A2.5 2.5 0 016.5 3H20v16H6.5A2.5 2.5 0 014 16.5z"/><path d="M4 6v11m5-10h7m-7 4h7m-7 4h4"/><path d="m17 2 1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>
    </Svg>
  );
});

export const IconSettings = memo(function IconSettings({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4l1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Svg>
  );
});

export const IconPlus = memo(function IconPlus({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
});

export const IconHome = memo(function IconHome({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M4 10.5L12 4l8 6.5V20a1 1 0 01-1 1h-5v-6h-4v6H5a1 1 0 01-1-1z" />
    </Svg>
  );
});

export const IconX = memo(function IconX({ className }: { className?: string }) {
  return (
    <Svg className={className} fill="currentColor">
      <path stroke="none" d="M6 4l6 8-6 8h3.2L12 14.5 14.8 20H18l-6-8 6-8h-3.2L12 9.5 9.2 4z" />
    </Svg>
  );
});

export const IconCheck = memo(function IconCheck({ className }: { className?: string }) {
  return (
    <Svg className={className} size={14}>
      <path d="M5 12l5 5L20 7" />
    </Svg>
  );
});

export const IconSpinner = memo(function IconSpinner({ className }: { className?: string }) {
  return (
    <Svg className={className} size={14}>
      <path d="M12 3a9 9 0 11-9 9" />
    </Svg>
  );
});

export const IconAlert = memo(function IconAlert({ className }: { className?: string }) {
  return (
    <Svg className={className} size={14}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v5m0 3h.01" />
    </Svg>
  );
});

export const IconTerminal = memo(function IconTerminal({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="m4 6 5 5-5 5" />
      <path d="M12 17h8" />
    </Svg>
  );
});
