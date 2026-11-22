import type * as React from "react";
import type * as SheetPrimitive from "@radix-ui/react-dialog";
export declare const Sheet: typeof SheetPrimitive.Root;
export declare const SheetTrigger: typeof SheetPrimitive.Trigger;
export declare const SheetClose: typeof SheetPrimitive.Close;
export declare const SheetPortal: typeof SheetPrimitive.Portal;
export declare const SheetOverlay: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay> &
    React.RefAttributes<HTMLDivElement>
>;
export declare const SheetContent: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content> & {
    side?: "top" | "bottom" | "left" | "right";
  } & React.RefAttributes<HTMLDivElement>
>;
export declare function SheetHeader(props: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element;
export declare function SheetFooter(props: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element;
export declare const SheetTitle: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title> &
    React.RefAttributes<HTMLHeadingElement>
>;
export declare const SheetDescription: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description> &
    React.RefAttributes<HTMLParagraphElement>
>;
