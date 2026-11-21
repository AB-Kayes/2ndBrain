import type * as React from "react";

export const ScrollArea: React.FC<React.HTMLAttributes<HTMLDivElement>>;
export const ScrollBar: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { orientation?: "vertical" | "horizontal" }
>;
