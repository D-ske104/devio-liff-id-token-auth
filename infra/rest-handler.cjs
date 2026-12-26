// JWT オーソライザーの検証を通ったリクエストだけがここに届く
exports.handler = async (event) => {
  console.log(JSON.stringify({ reached: "rest", caseId: event.headers["x-case-id"] ?? null }));

  const { sub, name } = event.requestContext.authorizer.claims;
  return {
    statusCode: 200,
    headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify({ sub, name }),
  };
};
