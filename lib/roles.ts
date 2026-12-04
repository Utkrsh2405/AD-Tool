import type { MembershipRole } from "@prisma/client";

export const roleRank: Record<MembershipRole, number> = {
  OWNER: 5,
  ADMIN: 4,
  OPERATOR: 3,
  ANALYST: 2,
  VIEWER: 1,
};

export function hasRole(role: MembershipRole, minimumRole: MembershipRole) {
  return roleRank[role] >= roleRank[minimumRole];
}
