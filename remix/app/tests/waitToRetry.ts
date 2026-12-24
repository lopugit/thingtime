/** What a suite with real requests does after a 429 answer. It waits a short
 * `retry-after`. An hourly limit would stop the suite for up to an hour: then it
 * empties the counters of the disposable database, or fails when it has none.
 * The rows stay, because a request that runs may be using one. */
export const waitToRetry = async (response: Response, unstated = 5): Promise<void> => {
	const seconds = Number(response.headers.get('retry-after')) || unstated, mongo = process.env.TT_SHARED_TEST_MONGO;
	if (seconds <= 60) return new Promise((resolve) => setTimeout(resolve, 1000 * seconds));
	if (!mongo || !/^(127\.0\.0\.1|localhost)$/.test(new URL(mongo).hostname))
		throw new Error(`${response.url} is limited for ${seconds} s. Set TT_SHARED_TEST_MONGO to the local database of the test stack, or empty its rateLimits_v1.`);
	const { MongoClient } = await import('mongodb'), client = await new MongoClient(mongo).connect();
	try { await client.db().collection('rateLimits_v1').updateMany({ 'requests.0': { $exists: true } }, { $set: { requests: [] } } as object); } finally { await client.close(); }
};
