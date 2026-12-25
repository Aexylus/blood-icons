import * as React from "react";
import { cn } from "@/lib/utils";

const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-2xl border border-[#ead6da] bg-white/95 text-card-foreground shadow-[0_2px_12px_rgba(136,19,55,0.045)] backdrop-blur-md",
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = "Card";

export { Card };
