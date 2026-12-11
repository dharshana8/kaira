import { getMlInsights } from '../services/mlInsights.service.js';

export async function getMlInsightsHandler(req, res, next) {
  try {
    const insights = await getMlInsights(
      req.user,
      req.query,
      {
        serviceUrl: req.app.get('mlServiceUrl'),
        fetchFn: req.app.get('mlFetchFn') || fetch,
      }
    );
    return res.status(200).json({ success: true, data: insights });
  } catch (error) {
    return next(error);
  }
}
