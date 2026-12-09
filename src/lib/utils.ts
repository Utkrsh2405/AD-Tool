import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const PLATFORM_LABEL = { SHOPIFY: "Shopify", META: "Meta Ads", GOOGLE: "Google Ads" } as const;
export const PLATFORM_SLUG = { SHOPIFY: "shopify", META: "meta", GOOGLE: "google" } as const;
