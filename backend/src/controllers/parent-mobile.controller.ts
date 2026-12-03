import { Request, Response } from 'express';
import { getGuardianSession } from './guardian.controller';
import {
  loginGuardianParentMobile,
  loginStudentParentMobile,
  ParentMobileError,
  refreshParentMobileToken,
  registerAuthenticatedParentDevice,
  revokeParentDevice,
} from '../services/parent-mobile.service';

function handleMobileError(res: Response, error: unknown, fallback: string) {
  if (error instanceof ParentMobileError) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  console.error('[ParentMobile]', error);
  return res.status(500).json({ success: false, error: fallback });
}

function resolveAuthenticatedOwner(req: Request) {
  const user = (req as Request & { user?: { studentId?: string; student_id?: string; deviceId?: string } }).user;
  return {
    studentId: user?.studentId || user?.student_id || null,
    guardian: getGuardianSession(req),
    deviceId: user?.deviceId || null,
  };
}

export const postParentMobileLogin = async (req: Request, res: Response) => {
  try {
    res.json(await loginStudentParentMobile(req.body));
  } catch (error) {
    handleMobileError(res, error, 'Failed to sign in');
  }
};

export const postGuardianMobileLogin = async (req: Request, res: Response) => {
  try {
    res.json(await loginGuardianParentMobile(req.body));
  } catch (error) {
    handleMobileError(res, error, 'Guardian sign-in failed');
  }
};

export const postParentMobileRefresh = async (req: Request, res: Response) => {
  try {
    res.json(await refreshParentMobileToken(req.body));
  } catch (error) {
    handleMobileError(res, error, 'Failed to refresh session');
  }
};

export const postParentMobileLogout = async (req: Request, res: Response) => {
  try {
    const installationId = typeof req.body?.installation_id === 'string' ? req.body.installation_id.trim() : null;
    await revokeParentDevice(resolveAuthenticatedOwner(req), installationId);
    res.json({ success: true });
  } catch (error) {
    handleMobileError(res, error, 'Failed to sign out');
  }
};

export const postRegisterParentDevice = async (req: Request, res: Response) => {
  try {
    const result = await registerAuthenticatedParentDevice(resolveAuthenticatedOwner(req), req.body);
    res.json({ success: true, device_id: result.deviceId });
  } catch (error) {
    handleMobileError(res, error, 'Failed to register push device');
  }
};

export const deleteParentDevice = async (req: Request, res: Response) => {
  try {
    const installationId = typeof req.body?.installation_id === 'string'
      ? req.body.installation_id.trim()
      : typeof req.query.installation_id === 'string'
        ? req.query.installation_id.trim()
        : null;
    await revokeParentDevice(resolveAuthenticatedOwner(req), installationId);
    res.json({ success: true });
  } catch (error) {
    handleMobileError(res, error, 'Failed to unregister push device');
  }
};
