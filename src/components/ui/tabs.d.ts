import type * as React from "react";
import type * as TabsPrimitive from "@radix-ui/react-tabs";
export declare const Tabs: typeof TabsPrimitive.Root;
export declare const TabsList: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> & React.RefAttributes<HTMLDivElement>
>;
export declare const TabsTrigger: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> &
    React.RefAttributes<HTMLButtonElement>
>;
export declare const TabsContent: React.ForwardRefExoticComponent<
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content> & React.RefAttributes<HTMLDivElement>
>;
