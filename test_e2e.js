const http = require("http");

function apiGet(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "127.0.0.1",
      port: 3000,
      path: "/api" + path,
      method: "GET",
    };
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, json: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: data });
        }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

let PASS = 0,
  FAIL = 0;
function check(name, cond, info) {
  if (cond) {
    PASS++;
    console.log("  ✓ " + name + (info ? "  (" + info + ")" : ""));
  } else {
    FAIL++;
    console.log("  ✗ " + name + (info ? "  (" + info + ")" : ""));
  }
}

(async () => {
  try {
    console.log("\n========== A. 进口记录列表 ==========");

    console.log("\n--- A1. 默认分页 ---");
    const a1 = await apiGet("/imports?page=1&pageSize=5");
    check("HTTP 200", a1.status === 200 && a1.json.code === 0);
    const totalDefault = a1.json.data?.total;
    console.log(
      "    total=" + totalDefault + " list.len=" + a1.json.data?.list?.length,
    );

    console.log("\n--- A2. includeSuspended=true ---");
    const a2 = await apiGet(
      "/imports?page=1&pageSize=100&includeSuspended=true",
    );
    const totalAll = a2.json.data?.total;
    check(
      "包含后total更大",
      totalAll > totalDefault,
      totalAll + " > " + totalDefault,
    );

    console.log("\n--- A3. 多月份区间 无越界 ---");
    const a3 = await apiGet(
      "/imports?page=1&pageSize=200&startMonth=2023-01&endMonth=2025-06",
    );
    const bad = a3.json.data.list.filter((r) => {
      const c = r.category;
      return (
        c &&
        c.status === "暂停" &&
        c.suspensionDate &&
        r.yearMonth >= c.suspensionDate.substring(0, 7)
      );
    });
    check("默认过滤后无越界", bad.length === 0, "越界=" + bad.length);

    console.log("\n--- A4. 柚子全量 vs 默认 差值正确 ---");
    const a4 = await apiGet(
      "/imports?page=1&pageSize=200&startMonth=2024-01&endMonth=2024-12&includeSuspended=true",
    );
    const a5 = await apiGet(
      "/imports?page=1&pageSize=200&startMonth=2024-01&endMonth=2024-12",
    );
    const po4 = a4.json.data.list.filter((r) => r.categoryId === 33);
    const po5 = a5.json.data.list.filter((r) => r.categoryId === 33);
    const shouldExclude = po4.filter((r) => {
      const c = r.category;
      return (
        c.suspensionDate && r.yearMonth >= c.suspensionDate.substring(0, 7)
      );
    });
    check(
      "差值相等",
      po4.length - po5.length === shouldExclude.length,
      "差=" + (po4.length - po5.length) + " 应排除=" + shouldExclude.length,
    );

    console.log("\n========== B. 统计接口 ==========");

    console.log("\n--- B1. overview 2024-06 ---");
    const b1 = await apiGet("/statistics/overview?yearMonth=2024-06");
    check("HTTP 200", b1.status === 200 && b1.json.code === 0);
    const ovVal = b1.json.data.imports.totalValue;
    console.log("    ovVal=" + ovVal);

    console.log("\n--- B2. 列表SUM == overview 2024-06 ---");
    const b1c = await apiGet("/imports?page=1&pageSize=2000&yearMonth=2024-06");
    const listSum = b1c.json.data.list.reduce(
      (s, r) => s + parseFloat(r.value || 0),
      0,
    );
    console.log(
      "    listSum=" +
        listSum.toFixed(2) +
        " ovVal=" +
        parseFloat(ovVal).toFixed(2),
    );
    check("口径一致", Math.abs(listSum - ovVal) < 0.01);

    console.log("\n--- B3. by-port 2024-06 ---");
    const b4 = await apiGet("/statistics/by-port?yearMonth=2024-06");
    check("HTTP 200", b4.status === 200 && b4.json.code === 0);
    const byPortSum = b4.json.data.list.reduce(
      (s, r) => s + parseFloat(r.totalValue || 0),
      0,
    );
    check(
      "by-port == overview",
      Math.abs(byPortSum - ovVal) < 0.01,
      byPortSum.toFixed(2) + " vs " + parseFloat(ovVal).toFixed(2),
    );

    console.log("\n--- B4. by-category 2024-06 ---");
    const b5 = await apiGet("/statistics/by-category?yearMonth=2024-06");
    check("HTTP 200", b5.status === 200 && b5.json.code === 0);
    const byCatSum = b5.json.data.list.reduce(
      (s, r) => s + parseFloat(r.totalValue || 0),
      0,
    );
    check("by-category == overview", Math.abs(byCatSum - ovVal) < 0.01);

    console.log("\n--- B5. by-country 2024-06 ---");
    const b6 = await apiGet("/statistics/by-country?yearMonth=2024-06");
    check("HTTP 200", b6.status === 200 && b6.json.code === 0);
    const byCountrySum = b6.json.data.list.reduce(
      (s, r) => s + parseFloat(r.totalValue || 0),
      0,
    );
    check("by-country == overview", Math.abs(byCountrySum - ovVal) < 0.01);

    console.log("\n--- B6. time-series 2024-01~06 ---");
    const b7 = await apiGet(
      "/statistics/time-series?startMonth=2024-01&endMonth=2024-06",
    );
    check("HTTP 200", b7.status === 200 && b7.json.code === 0);
    const tsSum = b7.json.data.list.reduce(
      (s, r) => s + parseFloat(r.totalValue || 0),
      0,
    );
    const b7b = await apiGet(
      "/statistics/overview?startMonth=2024-01&endMonth=2024-06",
    );
    const ovRange = b7b.json.data.imports.totalValue;
    check(
      "time-series == overview区间",
      Math.abs(tsSum - ovRange) < 0.01,
      tsSum.toFixed(2) + " vs " + parseFloat(ovRange).toFixed(2),
    );

    console.log("\n--- B7. category/33/yoy 柚子 ---");
    const b8 = await apiGet("/statistics/category/33/yoy?yearMonth=2024-06");
    check("HTTP 200", b8.status === 200 && b8.json.code === 0);
    const yoy = b8.json.data;
    const trendSum = yoy.monthlyTrend.currentYear.reduce(
      (s, r) => s + parseFloat(r.value || 0),
      0,
    );
    check(
      "月趋势==YTD",
      Math.abs(trendSum - yoy.ytdComparison.current.value) < 0.01,
    );

    console.log("\n--- B8. 柚子YTD差值==17000 ---");
    const b9 = await apiGet(
      "/statistics/category/33/yoy?yearMonth=2024-06&includeSuspended=true",
    );
    const yoyAll = b9.json.data;
    const diff =
      yoyAll.ytdComparison.current.value - yoy.ytdComparison.current.value;
    check("差值=17000", Math.abs(diff - 17000) < 0.01, "diff=" + diff);

    console.log("\n--- B9. port/1/ranking ---");
    const b10 = await apiGet("/statistics/port/1/ranking?yearMonth=2024-06");
    check(
      "HTTP 200",
      b10.status === 200 && b10.json.code === 0,
      "code=" + b10.json.code,
    );

    console.log("\n--- B10. policy-overview ---");
    const b11 = await apiGet("/statistics/policy-overview");
    check(
      "HTTP 200",
      b11.status === 200 && b11.json.code === 0,
      "code=" + b11.json.code,
    );

    console.log("\n--- B11. policy-impact/1 ---");
    const b12 = await apiGet("/statistics/policy-impact/1?yearMonth=2024-06");
    check(
      "HTTP 200",
      b12.status === 200 && b12.json.code === 0,
      "code=" + b12.json.code,
    );

    console.log("\n--- B12. policy-yoy/1 ---");
    const b13 = await apiGet("/statistics/policy-yoy/1?yearMonth=2024-06");
    check(
      "HTTP 200",
      b13.status === 200 && b13.json.code === 0,
      "code=" + b13.json.code,
    );

    console.log("\n========== C. 多月份印证 ==========");

    const months = ["2023-09", "2024-01", "2024-02", "2024-06", "2025-01"];
    for (const m of months) {
      const rDef = await apiGet("/imports?page=1&pageSize=1000&yearMonth=" + m);
      const rAll = await apiGet(
        "/imports?page=1&pageSize=1000&yearMonth=" +
          m +
          "&includeSuspended=true",
      );
      const defVal = rDef.json.data.list.reduce(
        (s, r) => s + parseFloat(r.value || 0),
        0,
      );
      const allVal = rAll.json.data.list.reduce(
        (s, r) => s + parseFloat(r.value || 0),
        0,
      );
      const ovDef = (await apiGet("/statistics/overview?yearMonth=" + m)).json
        .data.imports.totalValue;
      const ovAll = (
        await apiGet(
          "/statistics/overview?yearMonth=" + m + "&includeSuspended=true",
        )
      ).json.data.imports.totalValue;
      const listDiff = allVal - defVal;
      const ovDiff = ovAll - ovDef;
      const ok1 = Math.abs(defVal - ovDef) < 0.01;
      const ok2 = Math.abs(listDiff - ovDiff) < 0.01;
      const info =
        "列表默认=" +
        defVal.toFixed(0) +
        " ov默认=" +
        ovDef.toFixed(0) +
        " 差列表=" +
        listDiff.toFixed(0) +
        " 差ov=" +
        ovDiff.toFixed(0);
      check(m + " 列表=overview & 差值一致", ok1 && ok2, info);
    }

    console.log("\n\n========================================");
    console.log("  通过: " + PASS + "  失败: " + FAIL);
    console.log("========================================\n");
    process.exit(FAIL === 0 ? 0 : 1);
  } catch (e) {
    console.error("\n✗ 崩溃:", e.message);
    console.error(e.stack);
    process.exit(1);
  }
})();
