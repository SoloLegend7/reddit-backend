const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');

const app = express();
app.use(cors());
app.use(express.json());

const REDDIT_BASE = 'https://www.reddit.com';

// Cache for subreddit data
const cache = {
  posts: {},
  timestamp: {}
};

const CACHE_DURATION = 5 * 60 * 1000; // 5 minutes

// Fetch posts from a subreddit
async function getSubredditPosts(subreddit, limit = 10) {
  try {
    // Handle both r/name and u/name formats
    const isUser = subreddit.startsWith('u/');
    const name = subreddit.replace(/^(r\/|u\/)/, '');

    const url = isUser
      ? `${REDDIT_BASE}/user/${name}/posts.json?limit=${limit}`
      : `${REDDIT_BASE}/r/${name}/top.json?t=week&limit=${limit}`;

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'RedditCast/1.0'
      }
    });

    if (!response.ok) {
      throw new Error(`Reddit API error: ${response.status}`);
    }

    const data = await response.json();

    if (!data.data || !data.data.children) {
      return [];
    }

    return data.data.children.map(post => ({
      id: post.data.id,
      title: post.data.title,
      subreddit: post.data.subreddit,
      upvotes: post.data.score,
      comments: post.data.num_comments,
      url: post.data.url,
      selftext: post.data.selftext.substring(0, 300),
      author: post.data.author,
      created: post.data.created_utc,
      thumbnail: post.data.thumbnail
    }));
  } catch (error) {
    console.error(`Error fetching from ${subreddit}:`, error);
    return [];
  }
}

// Get posts from multiple subreddits
async function getMultiplePosts(subreddits, limit = 5) {
  const allPosts = [];

  for (const subreddit of subreddits) {
    const posts = await getSubredditPosts(subreddit, limit);
    allPosts.push(...posts);
  }

  // Sort by upvotes and return
  return allPosts.sort((a, b) => b.upvotes - a.upvotes).slice(0, 20);
}

// API endpoint: Get posts from subreddits
app.get('/api/posts', async (req, res) => {
  try {
    const { subreddits } = req.query;

    if (!subreddits) {
      return res.status(400).json({ error: 'subreddits parameter required' });
    }

    const subs = subreddits.split(',').map(s => s.trim());
    const posts = await getMultiplePosts(subs, 5);

    res.json({ success: true, posts, count: posts.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// API endpoint: Get single subreddit posts
app.get('/api/subreddit/:name', async (req, res) => {
  try {
    const name = req.params.name;
    const limit = req.query.limit || 10;

    const cacheKey = `${name}-${limit}`;
    const now = Date.now();

    // Check cache
    if (cache.posts[cacheKey] && (now - cache.timestamp[cacheKey]) < CACHE_DURATION) {
      return res.json({ success: true, posts: cache.posts[cacheKey], cached: true });
    }

    const posts = await getSubredditPosts(`r/${name}`, limit);

    // Cache result
    cache.posts[cacheKey] = posts;
    cache.timestamp[cacheKey] = now;

    res.json({ success: true, posts, cached: false });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// API endpoint: Get subreddit info
app.get('/api/subreddit-info/:name', async (req, res) => {
  try {
    const name = req.params.name;

    const response = await fetch(`${REDDIT_BASE}/r/${name}/about.json`, {
      headers: {
        'User-Agent': 'RedditCast/1.0'
      }
    });

    if (!response.ok) {
      return res.status(404).json({ error: 'Subreddit not found' });
    }

    const data = await response.json();

    res.json({
      success: true,
      info: {
        name: data.data.display_name,
        subscribers: data.data.subscribers,
        description: data.data.public_description,
        created: data.data.created_utc,
        url: data.data.url
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// API endpoint: Search subreddits
app.get('/api/search-subreddits', async (req, res) => {
  try {
    const { q } = req.query;

    if (!q) {
      return res.status(400).json({ error: 'q parameter required' });
    }

    const response = await fetch(`${REDDIT_BASE}/subreddits/search.json?q=${encodeURIComponent(q)}&limit=10`, {
      headers: {
        'User-Agent': 'RedditCast/1.0'
      }
    });

    if (!response.ok) {
      throw new Error(`Search failed: ${response.status}`);
    }

    const data = await response.json();

    const results = data.data.children.map(sub => ({
      name: sub.data.display_name,
      subscribers: sub.data.subscribers,
      description: sub.data.public_description
    }));

    res.json({ success: true, results });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    message: 'RedditCast Backend API',
    endpoints: [
      'GET /api/health',
      'GET /api/posts?subreddits=r/programming,r/technology',
      'GET /api/subreddit/:name?limit=10',
      'GET /api/subreddit-info/:name',
      'GET /api/search-subreddits?q=programming'
    ]
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`RedditCast backend running on port ${PORT}`);
});
