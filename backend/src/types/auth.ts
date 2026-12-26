import type { Role } from "@prisma/client";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
};

/** An admin as the database has them now, never as the token claims. */
export type ActiveAdmin = {
  id: string;
  isSuperAdmin: boolean;
};

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      /** Set by requireActiveAdmin on every /admin route. */
      admin?: ActiveAdmin;
    }
  }
}
