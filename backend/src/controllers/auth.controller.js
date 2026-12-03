import { loginUser, registerUser } from '../services/auth.service.js';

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
