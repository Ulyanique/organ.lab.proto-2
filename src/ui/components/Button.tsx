import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn";

type Variant = "ghost" | "outline" | "solid";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  active?: boolean;
  children: ReactNode;
}

const variants: Record<Variant, string> = {
  ghost: "text-[#80808a] hover:text-white",
  outline: "border border-[#26262c] text-[#80808a] hover:border-[#55555e] hover:text-white",
  solid: "border border-white text-white hover:bg-white hover:text-black",
};

/** Small, square-cornered instrument button. */
export function Button({
  variant = "ghost",
  active = false,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        variants[variant],
        active && "border-[#d8d8de] text-white",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
