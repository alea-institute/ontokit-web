import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", ...props }, ref) => {
    const element = useRef<HTMLButtonElement>(null);
    useImperativeHandle(ref, () => element.current!, []);

    // A button that disables itself while its action runs loses keyboard focus to
    // the page, or to the dialog around it. Take it back unless it moved elsewhere.
    const hadFocus = useRef(false);
    const disabled = !!props.disabled;
    useLayoutEffect(() => {
      const button = element.current!;
      if (disabled) {
        hadFocus.current = document.activeElement === button;
      } else if (hadFocus.current) {
        hadFocus.current = false;
        if (document.activeElement?.contains(button)) button.focus({ preventScroll: true });
      }
    }, [disabled]);

    return (
      <button
        className={cn(
          "inline-flex items-center justify-center rounded-md font-medium transition-colors cursor-pointer",
          "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900",
          "disabled:pointer-events-none disabled:opacity-50",
          {
            // Variants
            "bg-primary-600 text-white hover:bg-primary-500 focus-visible:ring-primary-500 dark:bg-primary-500 dark:hover:bg-primary-400 dark:focus-visible:ring-primary-400":
              variant === "primary",
            "bg-slate-100 text-slate-900 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700":
              variant === "secondary",
            "border border-slate-300 bg-transparent hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800":
              variant === "outline",
            "bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800":
              variant === "ghost",
            "bg-red-600 text-white hover:bg-red-500 focus-visible:ring-red-500":
              variant === "danger",
            // Sizes
            "h-8 px-3 text-sm": size === "sm",
            "h-10 px-4 text-sm": size === "md",
            "h-12 px-6 text-base": size === "lg",
          },
          className
        )}
        ref={element}
        {...props}
      />
    );
  }
);

Button.displayName = "Button";

export { Button };
