import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-[#efd5db] bg-[#faf0f2] text-[#7c3044]",
        soft: "border-[#f0c7d0] bg-[#fce8ec] text-[#9f1239]",
        outline: "border-[#e6ced3] bg-white text-[#6d4b53]",
        mono: "border-[#ebd4d9] bg-[#fdf6f7] text-[#881337] font-mono text-[10px]",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
