import { MembershipRole } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export class AuthorizationError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403 | 404,
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

const roleRank: Record<MembershipRole, number> = {
  OWNER: 5,
  ADMIN: 4,
  OPERATOR: 3,
  ANALYST: 2,
  VIEWER: 1,
};

export async function requireWorkspaceRole(
  workspaceId: string,
  minimumRole: MembershipRole,
) {
  const session = await auth();
  const userId = session?.user?.id;

  if (!userId) throw new AuthorizationError("Sign-in required.", 401);

  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });

  if (!membership) {
    throw new AuthorizationError("Workspace access denied.", 404);
  }
  if (roleRank[membership.role] < roleRank[minimumRole]) {
    throw new AuthorizationError("Insufficient workspace role.", 403);
  }

  return { userId, role: membership.role };
}
