/**
 * The response, or `undefined` when the request never completed. A browser reports a network
 * failure as a `TypeError`; any other error is not a transport failure and is thrown on.
 */
export const fetchOrUndefined = async (
  send: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response | undefined> => {
  try {
    return await send(url, init);
  } catch (error) {
    if (error instanceof TypeError) {
      return undefined;
    }
    throw error;
  }
};
