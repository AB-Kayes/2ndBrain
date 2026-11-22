import type * as React from "react";
import type * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
export declare const AlertDialog: typeof AlertDialogPrimitive.Root;
export declare const AlertDialogTrigger: typeof AlertDialogPrimitive.Trigger;
export declare const AlertDialogPortal: typeof AlertDialogPrimitive.Portal;
export declare const AlertDialogOverlay: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Overlay> &
    React.RefAttributes<HTMLDivElement>
>;
export declare const AlertDialogContent: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content> &
    React.RefAttributes<HTMLDivElement>
>;
export declare function AlertDialogHeader(
  props: React.HTMLAttributes<HTMLDivElement>
): React.JSX.Element;
export declare function AlertDialogFooter(
  props: React.HTMLAttributes<HTMLDivElement>
): React.JSX.Element;
export declare const AlertDialogTitle: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Title> &
    React.RefAttributes<HTMLHeadingElement>
>;
export declare const AlertDialogDescription: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Description> &
    React.RefAttributes<HTMLParagraphElement>
>;
export declare const AlertDialogAction: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Action> &
    React.RefAttributes<HTMLButtonElement>
>;
export declare const AlertDialogCancel: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Cancel> &
    React.RefAttributes<HTMLButtonElement>
>;
