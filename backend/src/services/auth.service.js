import { OAuth2Client } from 'google-auth-library';
import {
  DEFAULT_USER_ROLE,
  EMAIL_REGEX,
  USER_ROLES,
  User,
} from '../models/user.model.js';
import { AppError } from '../utils/appError.js';
import { signAccessToken } from '../utils/jwt.js';
import { validatePasswordStrength } from '../utils/validation.js';

/**
 * Resolves the role to assign during registration, preventing privilege escalation.
 *
 * @param {string | undefined} requestedRole
 * @param {{ role?: string } | undefined} requester
 * @returns {string}
 */
function resolveAssignedRole(requestedRole, requester) {
  if (requestedRole === undefined || requestedRole === null || requestedRole === '') {
    return DEFAULT_USER_ROLE;
  }

  if (!USER_ROLES.includes(requestedRole)) {
    throw new AppError(
      `Invalid role "${requestedRole}". Allowed roles: ${USER_ROLES.join(', ')}.`,
      400
    );
  }

  const isSuperAdmin = requester?.role === 'SUPER_ADMIN';

  if (requestedRole === 'SUPER_ADMIN' && !isSuperAdmin) {
    throw new AppError('Cannot self-register as SUPER_ADMIN.', 403);
  }

  if (requestedRole !== DEFAULT_USER_ROLE && !isSuperAdmin) {
    throw new AppError('Only an authorized SUPER_ADMIN can assign privileged roles.', 403);
  }

  return requestedRole;
}

/**
 * Registers a new user and returns the sanitized user profile with a JWT token.
 */
export async function registerUser({
  name,
  email,
  password,
  role,
  requester,
  jwtSecret,
  jwtExpiresIn,
}) {
  if (!name || typeof name !== 'string' || !name.trim()) {
    throw new AppError('Name is required.', 400);
  }
  if (!email || typeof email !== 'string' || !email.trim()) {
    throw new AppError('Email is required.', 400);
  }
  if (!password || typeof password !== 'string') {
    throw new AppError('Password is required.', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new AppError('Please provide a valid email address.', 400);
  }

  validatePasswordStrength(password);

  const assignedRole = resolveAssignedRole(role, requester);

  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    throw new AppError('An account with this email already exists.', 409);
  }

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password,
    role: assignedRole,
  });

  const token = signAccessToken(user, { jwtSecret, jwtExpiresIn });

  return {
    user: user.toJSON(),
    token,
  };
}

/**
 * Authenticates an active user by email and password and issues a JWT token.
 */
export async function loginUser({ email, password, jwtSecret, jwtExpiresIn }) {
  if (!email || typeof email !== 'string' || !email.trim()) {
    throw new AppError('Email is required.', 400);
  }
  if (!password || typeof password !== 'string') {
    throw new AppError('Password is required.', 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select('+password');

  if (!user) {
    throw new AppError('Invalid email or password.', 401);
  }

  if (!user.password) {
    throw new AppError(
      'This account uses Google Sign-In. Please continue with Google.',
      400
    );
  }

  const isPasswordValid = await user.comparePassword(password);
  if (!isPasswordValid) {
    throw new AppError('Invalid email or password.', 401);
  }

  if (!user.isActive) {
    throw new AppError('Account is inactive. Please contact an administrator.', 403);
  }

  const token = signAccessToken(user, { jwtSecret, jwtExpiresIn });

  return {
    user: user.toJSON(),
    token,
  };
}

/**
 * Verifies a Google OAuth authorization code or Google ID token via Google's OAuth2Client.
 *
 * @param {object} params
 * @param {string} [params.code]
 * @param {string} [params.redirectUri]
 * @param {string} [params.idToken]
 * @param {string} [params.googleClientId]
 * @param {string} [params.googleClientSecret]
 * @returns {Promise<{ googleId: string, email: string, emailVerified: boolean, name: string, avatar: string }>}
 */
export async function verifyGoogleCredentials({
  code,
  redirectUri,
  idToken,
  googleClientId,
  googleClientSecret,
}) {
  if (!googleClientId) {
    throw new AppError(
      'Google Sign-In is not configured on the server. Set GOOGLE_CLIENT_ID in backend/.env.',
      503
    );
  }

  let resolvedIdToken = typeof idToken === 'string' ? idToken.trim() : '';

  if (code && typeof code === 'string' && code.trim()) {
    if (!googleClientSecret) {
      throw new AppError(
        'Google OAuth client secret is not configured on the server. Set GOOGLE_CLIENT_SECRET in backend/.env.',
        503
      );
    }

    const effectiveRedirectUri =
      typeof redirectUri === 'string' && redirectUri.trim()
        ? redirectUri.trim()
        : 'postmessage';

    const oauthClient = new OAuth2Client(
      googleClientId,
      googleClientSecret,
      effectiveRedirectUri
    );

    try {
      const { tokens } = await oauthClient.getToken({
        code: code.trim(),
        redirect_uri: effectiveRedirectUri,
      });
      resolvedIdToken = tokens?.id_token || '';
    } catch {
      throw new AppError(
        'Failed to exchange Google authorization code. Please try signing in again.',
        401
      );
    }
  }

  if (!resolvedIdToken) {
    throw new AppError('Google authorization code or ID token is required.', 400);
  }

  const verifyClient = new OAuth2Client(googleClientId);
  let payload;
  try {
    const ticket = await verifyClient.verifyIdToken({
      idToken: resolvedIdToken,
      audience: googleClientId,
    });
    payload = ticket.getPayload();
  } catch {
    throw new AppError('Invalid or expired Google identity token.', 401);
  }

  if (!payload || !payload.sub || !payload.email) {
    throw new AppError('Google account payload is missing required email identity.', 401);
  }

  return {
    googleId: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: payload.name?.trim() || payload.email.split('@')[0],
    avatar: payload.picture?.trim() || '',
  };
}

/**
 * Authenticates or registers a user via verified Google OAuth credentials.
 */
export async function loginWithGoogle({
  code,
  redirectUri,
  idToken,
  googleClientId,
  googleClientSecret,
  googleAllowedDomains = [],
  jwtSecret,
  jwtExpiresIn,
  verifyGoogleFn = verifyGoogleCredentials,
}) {
  const googleProfile = await verifyGoogleFn({
    code,
    redirectUri,
    idToken,
    googleClientId,
    googleClientSecret,
  });

  if (!googleProfile.emailVerified) {
    throw new AppError(
      'Your Google email address must be verified before signing in.',
      403
    );
  }

  const normalizedEmail = googleProfile.email.trim().toLowerCase();
  if (!EMAIL_REGEX.test(normalizedEmail)) {
    throw new AppError('Google account provided an invalid email address.', 400);
  }

  if (Array.isArray(googleAllowedDomains) && googleAllowedDomains.length > 0) {
    const emailDomain = normalizedEmail.split('@')[1];
    if (!googleAllowedDomains.includes(emailDomain)) {
      throw new AppError(
        'Your Google email domain is not authorized for this workspace.',
        403
      );
    }
  }

  let user = await User.findOne({
    $or: [{ googleId: googleProfile.googleId }, { email: normalizedEmail }],
  });

  if (user) {
    if (user.approvalStatus === 'DENIED') {
      throw new AppError(
        user.approvalGreeting || 'Your sign-up request was denied by an administrator.',
        403
      );
    }
    if (!user.isActive) {
      throw new AppError('Account is inactive. Please contact an administrator.', 403);
    }

    if (user.googleId && user.googleId !== googleProfile.googleId) {
      throw new AppError(
        'This email is already linked to a different Google account.',
        409
      );
    }

    let dirty = false;
    if (!user.googleId) {
      user.googleId = googleProfile.googleId;
      dirty = true;
    }
    if (!user.emailVerified) {
      user.emailVerified = true;
      dirty = true;
    }
    if (googleProfile.avatar && user.avatar !== googleProfile.avatar) {
      user.avatar = googleProfile.avatar;
      dirty = true;
    }
    if (user.authProvider === 'local') {
      user.authProvider = 'both';
      dirty = true;
    }
    if (dirty) {
      await user.save();
    }
  } else {
    user = await User.create({
      name: googleProfile.name,
      email: normalizedEmail,
      googleId: googleProfile.googleId,
      avatar: googleProfile.avatar || '',
      emailVerified: true,
      authProvider: 'google',
      role: DEFAULT_USER_ROLE,
      isActive: false,
      approvalStatus: 'PENDING',
      approvalGreeting: '',
    });

    return {
      user: user.toJSON(),
      token: null,
      pendingApproval: true,
    };
  }

  const token = signAccessToken(user, { jwtSecret, jwtExpiresIn });

  return {
    user: user.toJSON(),
    token,
    pendingApproval: false,
  };
}

/**
 * Lists user accounts (SUPER_ADMIN only) for reviewing pending sign-ups and managing access.
 */
export async function listUsers(query = {}) {
  const filter = {};
  if (query.isActive !== undefined && query.isActive !== '') {
    filter.isActive = String(query.isActive) === 'true';
  }
  if (query.search && String(query.search).trim()) {
    const regex = new RegExp(String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const users = await User.find(filter).sort({ isActive: 1, createdAt: -1 }).limit(100);
  return { users };
}

/**
 * Approves, activates, or deactivates a user account (SUPER_ADMIN only).
 */
export async function updateUserStatus(userId, payload, requester) {
  if (!userId || !/^[0-9a-fA-F]{24}$/.test(String(userId))) {
    throw new AppError('Invalid user ID.', 400);
  }
  const target = await User.findById(userId);
  if (!target) {
    throw new AppError('User not found.', 404);
  }
  if (target._id.toString() === requester._id.toString() && (payload?.isActive === false || payload?.approvalStatus === 'DENIED')) {
    throw new AppError('You cannot deactivate your own Super Admin account.', 400);
  }
  if (target._id.toString() === requester._id.toString() && payload?.role && payload.role !== 'SUPER_ADMIN') {
    throw new AppError('You cannot demote your own Super Admin role.', 400);
  }
  if (typeof payload?.approvalGreeting === 'string') {
    target.approvalGreeting = payload.approvalGreeting.trim().slice(0, 300);
  }
  if (payload?.approvalStatus === 'DENIED') {
    target.approvalStatus = 'DENIED';
    target.isActive = false;
  } else if (payload?.approvalStatus === 'APPROVED') {
    target.approvalStatus = 'APPROVED';
    target.isActive = true;
  } else if (typeof payload?.isActive === 'boolean') {
    target.isActive = payload.isActive;
    target.approvalStatus = payload.isActive ? 'APPROVED' : 'PENDING';
  }
  if (payload?.role && USER_ROLES.includes(payload.role)) {
    target.role = payload.role;
  }
  await target.save();
  return target.toJSON();
}

/**
 * Approves or denies a user by email (pre-approving new Google sign-ups or updating existing accounts).
 */
export async function reviewUserByEmail(payload, requester) {
  const rawEmail = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!EMAIL_REGEX.test(rawEmail)) {
    throw new AppError('Please provide a valid email address.', 400);
  }

  const action = String(payload?.action || '').trim().toUpperCase();
  if (action !== 'APPROVE' && action !== 'DENY') {
    throw new AppError('Action must be APPROVE or DENY.', 400);
  }

  const greeting =
    typeof payload?.greeting === 'string' && payload.greeting.trim()
      ? payload.greeting.trim().slice(0, 300)
      : action === 'APPROVE'
        ? 'Welcome to Kottravai Cluster! Your account has been approved.'
        : 'Your access request was denied by an administrator.';

  const role = payload?.role && USER_ROLES.includes(payload.role) ? payload.role : undefined;

  let target = await User.findOne({ email: rawEmail });
  if (target) {
    if (target._id.toString() === requester._id.toString() && action === 'DENY') {
      throw new AppError('You cannot deny your own Super Admin account.', 400);
    }
    target.isActive = action === 'APPROVE';
    target.approvalStatus = action === 'APPROVE' ? 'APPROVED' : 'DENIED';
    target.approvalGreeting = greeting;
    if (role) {
      target.role = role;
    }
    await target.save();
    return target.toJSON();
  }

  const fallbackName = rawEmail.split('@')[0].slice(0, 100) || 'Artisan';
  target = await User.create({
    name: fallbackName.length >= 2 ? fallbackName : `${fallbackName} user`,
    email: rawEmail,
    authProvider: 'google',
    emailVerified: true,
    role: role || DEFAULT_USER_ROLE,
    isActive: action === 'APPROVE',
    approvalStatus: action === 'APPROVE' ? 'APPROVED' : 'DENIED',
    approvalGreeting: greeting,
  });

  return target.toJSON();
}
