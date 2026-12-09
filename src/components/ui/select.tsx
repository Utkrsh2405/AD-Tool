import * as React from "react";
import { cn } from "@/lib/utils";
import { fieldClass } from "./input";

/** Native select, themed. Keeps full keyboard and mobile behaviour. */
export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(fieldClass, "pr-8", className)} {...p} />;
}
