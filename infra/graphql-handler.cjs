// OPENID_CONNECT 認可の検証を通ったリクエストだけがここに届く
exports.handler = async (event) => {
  console.log(JSON.stringify({ reached: "graphql", caseId: event.request.headers["x-case-id"] ?? null }));

  const { sub, claims } = event.identity;
  return { sub, name: claims.name };
};
