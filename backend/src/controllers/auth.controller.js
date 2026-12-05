import {
  listUsers,
  loginUser,
  loginWithGoogle,
  registerUser,
  reviewUserByEmail,
  updateUserStatus,
} from '../services/auth.service.js';

/**
 * POST /api/auth/register
 */
export async function register(req, res) {
  const { name, email, password, role } = req.body;

  const result = await registerUser({
    name,
    email,
    password,
    role,
    requester: req.user,
    jwtSecret: req.app.get('jwtSecret') || process.env.JWT_SECRET,
    jwtExpiresIn: req.app.get('jwtExpiresIn') || process.env.JWT_EXPIRES_IN || '1d',
  });

  res.status(201).json({
    success: true,
    message: 'User registered successfully.',
    data: result,
  });
}

/**
 * POST /api/auth/login
 */
export async function login(req, res) {
  const { email, password } = req.body;

  const result = await loginUser({
    email,
    password,
    jwtSecret: req.app.get('jwtSecret') || process.env.JWT_SECRET,
    jwtExpiresIn: req.app.get('jwtExpiresIn') || process.env.JWT_EXPIRES_IN || '1d',
  });

  res.status(200).json({
    success: true,
    message: 'Login successful.',
    data: result,
  });
}

/**
 * GET /api/auth/me
 */
export function getMe(req, res) {
  res.status(200).json({
    success: true,
    data: {
      user: req.user.toJSON(),
    },
  });
}

/**
 * GET /api/auth/google/config
 */
export function getGoogleConfig(req, res) {
  const clientId =
    req.app.get('googleClientId') || process.env.GOOGLE_CLIENT_ID?.trim() || '';
  const clientSecret =
    req.app.get('googleClientSecret') || process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
  const redirectUri =
    req.app.get('googleRedirectUri') || process.env.GOOGLE_REDIRECT_URI?.trim() || '';

  res.status(200).json({
    success: true,
    data: {
      enabled: Boolean(clientId),
      codeFlowEnabled: Boolean(clientId && clientSecret),
      clientId: clientId || null,
      redirectUri: redirectUri || null,
    },
  });
}

/**
 * Creates POST /api/auth/google handler with optional Google verifier injection for tests.
 *
 * @param {Function} [verifyGoogleFn]
 */
export function createGoogleLoginHandler(verifyGoogleFn) {
  return async function googleLogin(req, res) {
    const { code, redirectUri, idToken } = req.body ?? {};
    const googleClientId =
      req.app.get('googleClientId') || process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const googleClientSecret =
      req.app.get('googleClientSecret') || process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    const configuredRedirectUri =
      req.app.get('googleRedirectUri') || process.env.GOOGLE_REDIRECT_URI?.trim() || '';
    const googleAllowedDomains =
      req.app.get('googleAllowedDomains') ||
      (process.env.GOOGLE_ALLOWED_DOMAINS || '')
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);

    const result = await loginWithGoogle({
      code,
      redirectUri: redirectUri || configuredRedirectUri,
      idToken,
      googleClientId,
      googleClientSecret,
      googleAllowedDomains,
      jwtSecret: req.app.get('jwtSecret') || process.env.JWT_SECRET,
      jwtExpiresIn: req.app.get('jwtExpiresIn') || process.env.JWT_EXPIRES_IN || '1d',
      ...(verifyGoogleFn ? { verifyGoogleFn } : {}),
    });

    if (result.pendingApproval) {
      return res.status(202).json({
        success: true,
        message:
          'Google sign-up submitted. Your account is pending Super Admin approval before you can sign in.',
        data: {
          pendingApproval: true,
          user: result.user,
        },
      });
    }

    res.status(200).json({
      success: true,
      message: 'Google login successful.',
      data: result,
    });
  };
}

export async function listUsersHandler(req, res) {
  const result = await listUsers(req.query);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function updateUserStatusHandler(req, res) {
  const user = await updateUserStatus(req.params.id, req.body, req.user);
  const statusLabel =
    user.approvalStatus === 'DENIED'
      ? 'denied'
      : user.isActive
        ? 'approved and activated'
        : 'deactivated';
  res.status(200).json({
    success: true,
    message: `User ${statusLabel} successfully.`,
    data: { user },
  });
}

export async function reviewUserByEmailHandler(req, res) {
  const user = await reviewUserByEmail(req.body, req.user);
  res.status(200).json({
    success: true,
    message:
      user.approvalStatus === 'APPROVED'
        ? `Approved ${user.email} with greeting.`
        : `Denied ${user.email}.`,
    data: { user },
  });
}
