import type {
  InputHTMLAttributes,
  ReactElement,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { Children, cloneElement, isValidElement } from "react";
import { cn } from "@/components/ui/cn";

const baseControlClasses =
  "w-full rounded-md border border-control-border bg-background px-3 text-sm text-foreground transition-[border-color,background-color] duration-150 placeholder:text-muted hover:border-foreground/60 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger";

export function Input({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(baseControlClasses, "h-11", className)} {...props} />;
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(baseControlClasses, "h-11", className)} {...props}>
      {children}
    </select>
  );
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(baseControlClasses, "min-h-24 py-2.5", className)}
      {...props}
    />
  );
}

export function Checkbox({
  label,
  hint,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: ReactNode;
  hint?: string;
}) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-start gap-3 text-sm", className)}>
      <input
        className="mt-1 size-4 shrink-0 rounded border border-control-border accent-accent"
        type="checkbox"
        {...props}
      />
      <span>
        <span className="font-medium text-foreground">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs leading-5 text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const hintId = hint ? `${htmlFor}-hint` : undefined;
  const errorId = error ? `${htmlFor}-error` : undefined;

  // WCAG 2.2 AA (1.3.1, 3.3.1, 4.1.3): keep the control programmatically
  // associated with its hint and error text without every caller re-wiring
  // ARIA. Caller-provided aria-describedby values are preserved.
  const childArray = Children.toArray(children);
  const onlyChild =
    childArray.length === 1 && isValidElement(childArray[0])
      ? (childArray[0] as ReactElement<Record<string, unknown>>)
      : null;
  const describedBy = [
    (onlyChild?.props as { "aria-describedby"?: string } | undefined)?.[
      "aria-describedby"
    ],
    hintId,
    errorId,
  ]
    .filter(Boolean)
    .filter((value, index, all) => all.indexOf(value) === index)
    .join(" ");
  const control = onlyChild
    ? cloneElement(onlyChild, {
        ...(error ? { "aria-invalid": true } : {}),
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
      })
    : children;

  return (
    <div className={cn("space-y-1.5", className)}>
      <label className="block text-sm font-medium text-foreground" htmlFor={htmlFor}>
        {label}
        {required ? <span className="ml-1 text-accent-fg" aria-hidden="true">*</span> : null}
      </label>
      {control}
      {hint ? (
        <p className="text-xs leading-5 text-muted" id={hintId}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs leading-5 text-danger-fg" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
