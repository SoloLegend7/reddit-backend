const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const UA = 'RedditCast/1.0 (personal project)';

async function redditJson(path) {
  const res = await fetch(`https://www.reddit.com${path}`, {
    headers: { 'User-Agent': UA, 'Accept': 'application/json' }
  });
  if (!res.ok) throw new Error(`Reddit returned ${res.status}`);
  return res.json();
}

async function getSubredditPosts(name, limit = 5) {
  const data = await redditJson(`/r/${name}/top.json?t=week&limit=${limit}`);
  return (data.data?.children || []).map(c => ({
    id: c.data.id,
    title: c.data.title,
    subreddit: c.data.subreddit,
    upvotes: c.data.score,
    comments: c.data.num_comments,
    url: c.data.url,
    selftext: (c.data.selftext || '').substring(0, 300),
    author: c.data.author
  }));
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/posts', async (req, res) => {
  try {
    const subs = (req.query.subreddits || '')
      .split(',')
      .map(s => s.trim().replace(/^r\//, ''))
      .filter(Boolean);
    if (subs.length === 0) {
      return res.status(400).json({ success: false, error: 'subreddits parameter required' });
    }
    const results = await Promise.allSettled(subs.map(s => getSubredditPosts(s, 5)));
    const posts = results
      .filter(r => r.status === 'fulfilled')
      .flatMap(r => r.value)
      .sort((a, b) => b.upvotes - a.upvotes)
      .slice(0, 20);
    res.json({ success: true, posts, count: posts.length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.get('/api/subreddit-info/:name', async (req, res) => {
  try {
    const data = await redditJson(`/r/${req.params.name}/about.json`);
    const d = data.data;
    res.json({
      success: true,
      info: {
        name: d.display_name,
        subscribers: d.subscribers,
        description: d.public_description
      }
    });
  } catch (error) {
    res.status(404).json({ success: false, error: error.message });
  }
});

app.get('/', (req, res) => {
  res.json({ message: 'RedditCast backend is running. Try /api/health' });
});

// Vercel runs this app as a serverless function.
// Locally (npm start), it also listens on a port.
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`RedditCast backend on port ${PORT}`));
}

module.exports = app;
