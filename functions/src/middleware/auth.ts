import { getAuth } from "firebase-admin/auth";
import type { Request, Response, NextFunction } from "express";

export interface AuthUser {
  uid: string;
  email: string | null;
}

// Extend Express Request via declaration merging
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;

  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Missing or malformed Authorization header" });
    return;
  }

  const token = header.slice(7);

  try {
    const decoded = await getAuth().verifyIdToken(token);
    req.user = {
      uid: decoded.uid,
      email: decoded.email || null,
    };
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
  }
}
