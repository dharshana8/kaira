import {
  completeMyArtisanProfile,
  createArtisan,
  getArtisanById,
  getMyArtisanProfile,
  listArtisans,
  updateArtisan,
  updateArtisanStatus,
} from '../services/artisan.service.js';

export async function createArtisanHandler(req, res) {
  const artisan = await createArtisan(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Artisan registered successfully.',
    data: { artisan },
  });
}

export async function listArtisansHandler(req, res) {
  const result = await listArtisans(req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getArtisanByIdHandler(req, res) {
  const artisan = await getArtisanById(req.params.id, req.user);
  res.status(200).json({
    success: true,
    data: { artisan },
  });
}

export async function updateArtisanHandler(req, res) {
  const artisan = await updateArtisan(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Artisan updated successfully.',
    data: { artisan },
  });
}

export async function updateArtisanStatusHandler(req, res) {
  const artisan = await updateArtisanStatus(
    req.params.id,
    req.body?.employmentStatus,
    req.user
  );
  res.status(200).json({
    success: true,
    message: 'Artisan employment status updated successfully.',
    data: { artisan },
  });
}

export async function getArtisanProfileHandler(req, res) {
  const artisan = await getArtisanById(req.params.id, req.user);
  res.status(200).json({
    success: true,
    data: { profile: artisan },
  });
}

export async function getMyArtisanProfileHandler(req, res) {
  const result = await getMyArtisanProfile(req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function completeMyArtisanProfileHandler(req, res) {
  const artisan = await completeMyArtisanProfile(req.body, req.user);
  res.status(201).json({
    success: true,
    message: 'Artisan profile completed successfully.',
    data: { artisan },
  });
}
