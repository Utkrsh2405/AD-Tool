"use client";
import { Button, type ButtonProps } from "./button";

/** Submit button that asks for confirmation first (works inside server-action forms). */
export function ConfirmButton({ message, ...p }: ButtonProps & { message: string }) {
  return (
    <Button
      type="submit"
      {...p}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    />
  );
}
