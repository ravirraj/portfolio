import { Check, Copy } from "lucide-react";

interface CopyIconSwapProps {
  copied: boolean;
  className?: string;
}

export function CopyIconSwap({
  copied,
  className = "h-3.5 w-3.5",
}: CopyIconSwapProps) {
  return (
    <span
      className={`relative inline-flex items-center justify-center ${className}`}
    >
      <Copy
        className={`${className} text-subtle transition-[opacity,transform,filter] duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:text-fg motion-reduce:scale-100 motion-reduce:blur-none ${
          copied
            ? "scale-95 opacity-0 blur-[2px]"
            : "scale-100 opacity-100 blur-0"
        }`}
        aria-hidden="true"
      />
      <Check
        className={`absolute ${className} text-green transition-[opacity,transform,filter] duration-[160ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:scale-100 motion-reduce:blur-none ${
          copied
            ? "scale-100 opacity-100 blur-0"
            : "scale-95 opacity-0 blur-[2px]"
        }`}
        aria-hidden="true"
      />
    </span>
  );
}
