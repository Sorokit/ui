import {
  type ComponentPropsWithoutRef,
  type ComponentPropsWithRef,
  type ElementType,
  forwardRef,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type PolymorphicRef<E extends ElementType> = ComponentPropsWithRef<E>["ref"];

type PolymorphicProps<E extends ElementType, Props extends object> = Props &
  Omit<ComponentPropsWithoutRef<E>, keyof Props | "as"> & {
    as?: E;
  };

type PolymorphicComponent<
  DefaultElement extends ElementType,
  Props extends object = object,
> = {
  <E extends ElementType = DefaultElement>(
    props: PolymorphicProps<E, Props> & { ref?: PolymorphicRef<E> },
  ): ReactElement | null;
  displayName?: string;
};

interface BaseProps {
  className?: string;
  children?: ReactNode;
}

interface CardOwnProps extends BaseProps {
  /** Dims the card and blocks its click handlers when the card itself is used as an interactive element. */
  disabled?: boolean;
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  onClickCapture?: (e: MouseEvent<HTMLElement>) => void;
}

export const Card = forwardRef<HTMLElement, CardOwnProps & { as?: ElementType }>(
  function Card({ as, className, children, disabled, onClick, onClickCapture, ...props }, ref) {
    const Component = (as ?? "div") as ElementType;

    // Runs in the capture phase so a disabled card blocks its onClick (and any
    // click handler a consumer attaches) even though "disabled" isn't a real
    // attribute on non-form elements like <div>.
    const handleClickCapture = (e: MouseEvent<HTMLElement>) => {
      if (disabled) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      onClickCapture?.(e);
    };

    const handleClick = (e: MouseEvent<HTMLElement>) => {
      if (disabled) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      onClick?.(e);
    };

    return (
      <Component
        ref={ref}
        aria-disabled={disabled || undefined}
        onClick={handleClick}
        onClickCapture={handleClickCapture}
        className={cn(
          "rounded-xl border border-line bg-surface",
          disabled && "opacity-40 pointer-events-none cursor-not-allowed",
          className,
        )}
        {...props}
      >
        {children}
      </Component>
    );
  },
) as PolymorphicComponent<"div", CardOwnProps>;
Card.displayName = "Card";

export const CardHeader = forwardRef<HTMLElement, BaseProps & { as?: ElementType }>(
  function CardHeader({ as, className, children, ...props }, ref) {
    const Component = (as ?? "div") as ElementType;
    return (
      <Component
        ref={ref}
        // flex-wrap / gap only take effect when a consumer makes the header a
        // flex row; they let title + actions wrap instead of overflowing on
        // narrow (< 380px) viewports.
        className={cn(
          "px-4 sm:px-5 py-4 border-b border-line flex-wrap gap-x-3 gap-y-2",
          className,
        )}
        {...props}
      >
        {children}
      </Component>
    );
  },
) as PolymorphicComponent<"div", BaseProps>;
CardHeader.displayName = "CardHeader";

type HeadingLevel = "h1" | "h2" | "h3" | "h4";

interface CardTitleProps extends ComponentPropsWithoutRef<"h3"> {
  /** Heading level to render. Defaults to "h3". */
  as?: HeadingLevel;
}

export const CardTitle = forwardRef<HTMLHeadingElement, CardTitleProps>(
  ({ as: Tag = "h3", className, children, ...props }, ref) => (
    <Tag
      ref={ref}
      className={cn("text-[14px] font-semibold text-ink", className)}
      {...props}
    >
      {children}
    </Tag>
  ),
);
CardTitle.displayName = "CardTitle";

export const CardDescription = forwardRef<HTMLElement, BaseProps & { as?: ElementType }>(
  function CardDescription({ as, className, children, ...props }, ref) {
    const Component = (as ?? "p") as ElementType;
    return (
      <Component
        ref={ref}
        className={cn("text-[12px] text-ink-3 mt-1", className)}
        {...props}
      >
        {children}
      </Component>
    );
  },
) as PolymorphicComponent<"p", BaseProps>;
CardDescription.displayName = "CardDescription";

interface CardContentOwnProps extends BaseProps {
  /** Removes the default p-5 padding, e.g. for full-bleed images or tables. */
  noPadding?: boolean;
}

export const CardContent = forwardRef<HTMLElement, CardContentOwnProps & { as?: ElementType }>(
  function CardContent(
    { as, className, children, noPadding, ...props },
    ref,
  ) {
    const Component = (as ?? "div") as ElementType;
    return (
      <Component
        ref={ref}
        className={cn(noPadding ? "p-0" : "p-5", className)}
        {...props}
      >
        {children}
      </Component>
    );
  },
) as PolymorphicComponent<"div", CardContentOwnProps>;
CardContent.displayName = "CardContent";

export const CardFooter = forwardRef<HTMLElement, BaseProps & { as?: ElementType }>(
  function CardFooter({ as, className, children, ...props }, ref) {
    const Component = (as ?? "div") as ElementType;
    return (
      <Component
        ref={ref}
        className={cn(
          "px-5 pb-5 pt-4 border-t border-line flex gap-3",
          className,
        )}
        {...props}
      >
        {children}
      </Component>
    );
  },
) as PolymorphicComponent<"div", BaseProps>;
CardFooter.displayName = "CardFooter";
