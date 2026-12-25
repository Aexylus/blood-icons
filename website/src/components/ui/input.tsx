import * as React from "react";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-xl border border-[#e6cfd4] bg-white px-3 py-1.5 text-sm text-[#231216] shadow-[0_1px_2px_rgba(136,19,55,0.03)] transition-colors placeholder:text-[#a2828a] focus-visible:outline-none focus-visible:border-[#e11d48] focus-visible:ring-2 focus-visible:ring-[#e11d48]/18 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
