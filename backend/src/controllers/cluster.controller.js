import {
  createCluster,
  getClusterArtisans,
  getClusterById,
  listClusters,
  updateCluster,
  updateClusterStatus,
} from '../services/cluster.service.js';

export async function createClusterHandler(req, res) {
  const cluster = await createCluster(req.body);
  res.status(201).json({
    success: true,
    message: 'Cluster created successfully.',
    data: { cluster },
  });
}

export async function listClustersHandler(req, res) {
  const result = await listClusters(req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}

export async function getClusterByIdHandler(req, res) {
  const cluster = await getClusterById(req.params.id, req.user);
  res.status(200).json({
    success: true,
    data: { cluster },
  });
}

export async function updateClusterHandler(req, res) {
  const cluster = await updateCluster(req.params.id, req.body, req.user);
  res.status(200).json({
    success: true,
    message: 'Cluster updated successfully.',
    data: { cluster },
  });
}

export async function updateClusterStatusHandler(req, res) {
  const cluster = await updateClusterStatus(req.params.id, req.body?.isActive);
  res.status(200).json({
    success: true,
    message: `Cluster ${cluster.isActive ? 'activated' : 'deactivated'} successfully.`,
    data: { cluster },
  });
}

export async function getClusterArtisansHandler(req, res) {
  const result = await getClusterArtisans(req.params.id, req.query, req.user);
  res.status(200).json({
    success: true,
    data: result,
  });
}
