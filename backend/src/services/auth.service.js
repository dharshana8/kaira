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
