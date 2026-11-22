import type * as React from "react";
import type * as SelectPrimitive from "@radix-ui/react-select";
export declare const Select: typeof SelectPrimitive.Root;
export declare const SelectGroup: typeof SelectPrimitive.Group;
export declare const SelectValue: typeof SelectPrimitive.Value;
export declare const SelectTrigger: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> &
    React.RefAttributes<HTMLButtonElement>
>;
export declare const SelectContent: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content> &
    React.RefAttributes<HTMLDivElement>
>;
export declare const SelectLabel: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label> &
    React.RefAttributes<HTMLDivElement>
>;
export declare const SelectItem: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item> &
    React.RefAttributes<HTMLDivElement>
>;
export declare const SelectSeparator: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator> &
    React.RefAttributes<HTMLDivElement>
>;
export declare const SelectScrollUpButton: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton> &
    React.RefAttributes<HTMLDivElement>
>;
export declare const SelectScrollDownButton: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton> &
    React.RefAttributes<HTMLDivElement>
>;
