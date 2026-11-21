import type * as React from "react";
import type * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";

export const DropdownMenu: typeof DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger: typeof DropdownMenuPrimitive.Trigger;
export const DropdownMenuContent: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content> &
    React.RefAttributes<React.ElementRef<typeof DropdownMenuPrimitive.Content>>
>;
export const DropdownMenuItem: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & {
    inset?: boolean;
  } & React.RefAttributes<React.ElementRef<typeof DropdownMenuPrimitive.Item>>
>;
export const DropdownMenuLabel: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Label> & {
    inset?: boolean;
  } & React.RefAttributes<React.ElementRef<typeof DropdownMenuPrimitive.Label>>
>;
export const DropdownMenuSeparator: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator> &
    React.RefAttributes<React.ElementRef<typeof DropdownMenuPrimitive.Separator>>
>;
export const DropdownMenuGroup: typeof DropdownMenuPrimitive.Group;
export const DropdownMenuPortal: typeof DropdownMenuPrimitive.Portal;
export const DropdownMenuSub: typeof DropdownMenuPrimitive.Sub;
export const DropdownMenuSubContent: typeof DropdownMenuPrimitive.SubContent;
export const DropdownMenuSubTrigger: typeof DropdownMenuPrimitive.SubTrigger;
export const DropdownMenuRadioGroup: typeof DropdownMenuPrimitive.RadioGroup;
export const DropdownMenuCheckboxItem: typeof DropdownMenuPrimitive.CheckboxItem;
export const DropdownMenuRadioItem: typeof DropdownMenuPrimitive.RadioItem;
export const DropdownMenuShortcut: React.FC<React.HTMLAttributes<HTMLSpanElement>>;
