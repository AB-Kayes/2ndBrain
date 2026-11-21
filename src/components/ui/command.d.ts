import type * as React from "react";
import type { Command as CommandPrimitive } from "cmdk";
import type { DialogProps } from "@radix-ui/react-dialog";

export const Command: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof CommandPrimitive> &
    React.RefAttributes<React.ElementRef<typeof CommandPrimitive>>
>;
export const CommandDialog: React.FC<
  DialogProps & { title?: string; description?: string }
>;
export const CommandInput: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input> &
    React.RefAttributes<React.ElementRef<typeof CommandPrimitive.Input>>
>;
export const CommandList: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.List> &
    React.RefAttributes<React.ElementRef<typeof CommandPrimitive.List>>
>;
export const CommandEmpty: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty> &
    React.RefAttributes<React.ElementRef<typeof CommandPrimitive.Empty>>
>;
export const CommandGroup: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group> &
    React.RefAttributes<React.ElementRef<typeof CommandPrimitive.Group>>
>;
export const CommandSeparator: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Separator> &
    React.RefAttributes<React.ElementRef<typeof CommandPrimitive.Separator>>
>;
export const CommandItem: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item> &
    React.RefAttributes<React.ElementRef<typeof CommandPrimitive.Item>>
>;
export const CommandShortcut: React.FC<React.HTMLAttributes<HTMLSpanElement>>;
