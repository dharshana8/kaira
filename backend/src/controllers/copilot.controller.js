import {
  getCopilotInsights,
  generateCopilotAnswer,
  sanitizeChatPayload,
} from '../services/copilot.service.js';

export async function getCopilotInsightsHandler(req, res, next) {
  try {
    const insights = await getCopilotInsights(req.user, req.query.cluster);
    return res.status(200).json({ success: true, data: insights });
  } catch (error) {
    return next(error);
  }
}

export async function postCopilotChatHandler(req, res, next) {
  try {
    const { question, history } = sanitizeChatPayload(req.body);
    const insights = await getCopilotInsights(req.user, req.body.cluster);
    const answer = await generateCopilotAnswer({
      question,
      history,
      insights,
      apiKey: req.app.get('geminiApiKey'),
      model: req.app.get('geminiModel'),
      fetchFn: req.app.get('geminiFetchFn') || fetch,
    });

    return res.status(200).json({
      success: true,
      data: { answer, insights },
    });
  } catch (error) {
    return next(error);
  }
}
