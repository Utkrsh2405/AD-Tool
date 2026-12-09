import type { Role } from "@prisma/client";

const RANK: Record<Role, number> = { VIEWER: 0, ANALYST: 1, MARKETER: 2, ADMIN: 3, OWNER: 4 };

export function hasRole(role: Role, min: Role) {
  return RANK[role] >= RANK[min];
}

export function assertRole(role: Role, min: Role) {
  if (!hasRole(role, min)) throw new Error(`Requires ${min} role`);
}
