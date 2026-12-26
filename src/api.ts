export interface ApiResult {
  readonly status: number;
  readonly body: unknown;
}

const toResult = async (response: Response): Promise<ApiResult> => ({
  status: response.status,
  body: await response.json()
});

export const callRest = async (idToken: string): Promise<ApiResult> =>
  toResult(
    await fetch(import.meta.env.VITE_REST_URL, {
      headers: { Authorization: `Bearer ${idToken}` }
    })
  );

export const callGraphql = async (idToken: string): Promise<ApiResult> =>
  toResult(
    await fetch(import.meta.env.VITE_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify({ query: "query { me { sub name } }" })
    })
  );
