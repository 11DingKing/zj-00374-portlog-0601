const http = require("http");

function apiGet(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "127.0.0.1",
      port: 3000,
      path: "/api" + path,
      method: "GET",
    };
    console.log("[REQ]", options.path);
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        console.log("[RES status]", res.statusCode);
        try {
          const json = JSON.parse(data);
          if (json.code !== 0) console.log("[RES err]", json);
          resolve(json);
        } catch (e) {
          console.log("[RES raw]", data.substring(0, 500));
          resolve(data);
        }
      });
    });
    req.on("error", (e) => {
      console.log("[REQ ERROR]", e.message);
      reject(e);
    });
    req.end();
  });
}

(async () => {
  try {
    console.log("========== 健康检查 ==========");
    await apiGet("/health");
    console.log();

    console.log("========== 测试1: 进口记录列表 ==========");
    const r1 = await apiGet("/import-records?page=1&pageSize=3");
    console.log("code:", r1.code, "msg:", r1.message);
    if (r1.code === 0) {
      console.log("total:", r1.data?.total, "list长度:", r1.data?.list?.length);
      r1.data?.list?.slice(0, 2).forEach((x, i) =>
        console.log(
          `  [${i}] ym=${x.yearMonth} cat=${x.category?.name} status=${x.category?.status}`,
        ),
      );
    }
  } catch (e) {
    console.error("测试崩溃:", e.message);
  }
})();
