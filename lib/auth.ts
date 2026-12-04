import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { prisma } from "@/lib/prisma";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt" },
  callbacks: {
    async signIn({ user }) {
      if (!user.email) return false;
      await prisma.user.upsert({
        where: { email: user.email },
        create: {
          email: user.email,
          name: user.name,
          image: user.image,
          emailVerified: new Date(),
        },
        update: {
          name: user.name,
          image: user.image,
          emailVerified: new Date(),
        },
      });
      return true;
    },
    async session({ session }) {
      const email = session.user?.email;
      if (!email) throw new Error("Authenticated session is missing an email address.");
      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (!user) throw new Error("Authenticated user record was not found.");
      session.user.id = user.id;
      return session;
    },
  },
});
