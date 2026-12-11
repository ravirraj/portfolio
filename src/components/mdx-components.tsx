import type { ComponentPropsWithoutRef } from "react";

export const mdxComponents = {
  h2: ({ children }: ComponentPropsWithoutRef<"h2">) => (
    <h2 className="mt-12 mb-4 text-xl font-medium tracking-[-0.02em] text-fg first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }: ComponentPropsWithoutRef<"h3">) => (
    <h3 className="mt-8 mb-3 text-base font-medium tracking-[-0.01em] text-fg">
      {children}
    </h3>
  ),
  p: ({ children }: ComponentPropsWithoutRef<"p">) => (
    <p className="mb-4 text-[15px] leading-[1.75] text-muted">{children}</p>
  ),
  ul: ({ children }: ComponentPropsWithoutRef<"ul">) => (
    <ul className="mb-6 list-disc space-y-2.5 ps-5 text-[15px] leading-[1.75] text-muted marker:text-subtle">
      {children}
    </ul>
  ),
  li: ({ children }: ComponentPropsWithoutRef<"li">) => <li>{children}</li>,
  strong: ({ children }: ComponentPropsWithoutRef<"strong">) => (
    <strong className="font-medium text-fg">{children}</strong>
  ),
  code: ({ children, className }: ComponentPropsWithoutRef<"code">) => {
    const isBlock = Boolean(className);
    if (isBlock) {
      return (
        <code className="font-mono text-[13px] leading-6 text-fg">
          {children}
        </code>
      );
    }
    return (
      <code className="rounded border border-line bg-tint px-1.5 py-0.5 font-mono text-[13px] text-fg">
        {children}
      </code>
    );
  },
  pre: ({ children }: ComponentPropsWithoutRef<"pre">) => (
    <pre className="my-6 overflow-x-auto rounded-xl border border-line bg-card p-4 sm:p-5">
      {children}
    </pre>
  ),
  blockquote: ({ children }: ComponentPropsWithoutRef<"blockquote">) => (
    <blockquote className="my-6 border-s-2 border-accent ps-4 text-sm italic text-muted">
      {children}
    </blockquote>
  ),
};
