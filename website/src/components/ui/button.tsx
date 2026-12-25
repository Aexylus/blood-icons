import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 cursor-pointer select-none",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_2px_8px_rgba(190,18,60,0.22)] hover:bg-[#9f1239] active:bg-[#881337]",
        secondary:
          "bg-secondary text-secondary-foreground border border-[#e8cfd5] hover:bg-[#f6dce3] active:bg-[#f0cdd6]",
        outline:
          "border border-[#e6ced3] bg-white text-[#3a1d24] hover:bg-[#fdf2f4] hover:border-[#dfb5bf] hover:text-[#9f1239]",
        ghost:
          "text-[#643e47] hover:bg-[#fce8ec] hover:text-[#9f1239]",
        subtle:
          "bg-[#fce8ec] text-[#9f1239] border border-[#f2c6d0] hover:bg-[#fad6de]",
        destructive:
          "bg-[#991b1b] text-white hover:bg-[#7f1d1d]",
      },
      size: {
        default: "h-9 px-3.5 py-2",
        sm: "h-8 rounded-lg px-2.5 text-xs",
        xs: "h-7 rounded-lg px-2 text-[11px]",
        lg: "h-10 rounded-xl px-5",
        icon: "h-9 w-9",
        "icon-sm": "h-7.5 w-7.5 rounded-lg",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
