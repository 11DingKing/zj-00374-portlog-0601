const { ImportRecord, Port, FruitCategory, sequelize } = require("./models");
const { Op, col, fn } = require("sequelize");
const { buildCategoryInclude } = require("./utils/queryFilters");

async function test() {
  try {
    console.log("========== 测试1: 列表查询（默认排除暂停） ==========");
    const categoryInclude1 = buildCategoryInclude({
      includeSuspended: "false",
      attributes: ["id", "name", "status", "suspensionDate"],
    });
    console.log("categoryInclude.where:", categoryInclude1.where ? JSON.stringify(categoryInclude1.where, null, 2).substring(0, 500) : "(无)");
    console.log("categoryInclude.required:", categoryInclude1.required);

    const r1 = await ImportRecord.findAndCountAll({
      include: [
        { model: Port, as: "port", attributes: ["id", "name"] },
        categoryInclude1,
      ],
      subQuery: false,
      offset: 0,
      limit: 10,
      order: [["yearMonth", "DESC"]],
      logging: (sql) => console.log("[SQL1]", sql.substring(0, 400) + "..."),
    });
    console.log("count:", r1.count, "rows:", r1.rows.length);
    r1.rows.forEach((r) => {
      const c = r.category;
      if (c) {
        console.log(
          `  ym=${r.yearMonth} cat=${c.name} status=${c.status} susDate=${c.suspensionDate || "-"}`,
        );
        if (c.status === "暂停" && c.suspensionDate) {
          const sd = c.suspensionDate.substring(0, 7);
          if (r.yearMonth >= sd) {
            console.log(`    !! 警告：这条应被排除但没被排除 ym=${r.yearMonth} >= sus=${sd}`);
          }
        }
      }
    });

    console.log(
      "\n========== 测试2: 列表查询（includeSuspended=true，包含暂停） ==========",
    );
    const r2 = await ImportRecord.findAndCountAll({
      include: [
        { model: Port, as: "port", attributes: ["id", "name"] },
        buildCategoryInclude({
          includeSuspended: "true",
          attributes: ["id", "name", "status", "suspensionDate"],
        }),
      ],
      subQuery: false,
      offset: 0,
      limit: 10,
      order: [["yearMonth", "DESC"]],
    });
    console.log("count:", r2.count, "rows:", r2.rows.length);
    const suspendedCount = r2.rows.filter((r) => r.category?.status === "暂停").length;
    console.log("其中暂停品类数:", suspendedCount);
    console.log("差异（被排除的暂停记录数）:", r2.count - r1.count);

    console.log(
      "\n========== 测试3: 多月份区间 2024-01 ~ 2024-12（默认排除） ==========",
    );
    const r3 = await ImportRecord.findAndCountAll({
      where: { yearMonth: { [Op.between]: ["2024-01", "2024-12"] } },
      include: [
        { model: Port, as: "port", attributes: ["id", "name"] },
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id", "name", "status", "suspensionDate"],
        }),
      ],
      subQuery: false,
      offset: 0,
      limit: 100,
    });
    console.log("count:", r3.count, "rows:", r3.rows.length);
    const months = new Set(r3.rows.map((x) => x.yearMonth));
    console.log("包含月份:", Array.from(months).sort());
    let badCount = 0;
    r3.rows.forEach((r) => {
      const c = r.category;
      if (c?.status === "暂停" && c.suspensionDate) {
        const sd = c.suspensionDate.substring(0, 7);
        if (r.yearMonth >= sd) {
          badCount++;
          console.log(`  !! 漏过滤: ${c.name} ym=${r.yearMonth} sus=${sd}`);
        }
      }
    });
    console.log("漏过滤数量:", badCount);

    console.log(
      "\n========== 测试4: 统计 overview（默认排除 vs 包含） ==========",
    );
    const fetchStats = async (includeSuspended) => {
      const s = await ImportRecord.findAll({
        where: { yearMonth: "2024-06" },
        attributes: [
          [fn("SUM", col("quantity")), "qty"],
          [fn("SUM", col("value")), "val"],
        ],
        include: [
          buildCategoryInclude({
            includeSuspended,
            attributes: [],
          }),
        ],
        raw: true,
      });
      return {
        qty: parseFloat(s[0]?.qty) || 0,
        val: parseFloat(s[0]?.val) || 0,
      };
    };
    const sDef = await fetchStats("false");
    const sAll = await fetchStats("true");
    console.log("默认排除 val:", sDef.val, "qty:", sDef.qty);
    console.log("包含暂停 val:", sAll.val, "qty:", sAll.qty);
    console.log(
      "差值（暂停品类贡献）:",
      (sAll.val - sDef.val).toFixed(2),
    );

    console.log(
      "\n========== 测试5: by-category 汇总 vs overview 一致性 ==========",
    );
    const bc = await ImportRecord.findAll({
      where: { yearMonth: "2024-06" },
      attributes: [
        [fn("SUM", col("value")), "val"],
      ],
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id", "name"],
        }),
      ],
      group: ["category_id"],
      subQuery: false,
      raw: true,
      nest: true,
    });
    const bcSum = bc.reduce((a, b) => a + (parseFloat(b.val) || 0), 0);
    console.log("by-category SUM(value):", bcSum.toFixed(2));
    console.log("overview      SUM(value):", sDef.val.toFixed(2));
    console.log(
      "差值（应为0）:",
      (bcSum - sDef.val).toFixed(2),
      (Math.abs(bcSum - sDef.val) < 0.01 ? "✓ 一致" : "✗ 不一致"),
    );

    console.log(
      "\n========== 测试6: 时间序列（逐月，默认排除 vs 包含） ==========",
    );
    const fetchTS = async (includeSuspended) => {
      return await ImportRecord.findAll({
        where: { yearMonth: { [Op.between]: ["2024-01", "2024-06"] } },
        attributes: [
          "yearMonth",
          [fn("SUM", col("value")), "val"],
        ],
        include: [
          buildCategoryInclude({ includeSuspended, attributes: [] }),
        ],
        group: ["yearMonth"],
        order: [["yearMonth", "ASC"]],
        subQuery: false,
        raw: true,
      });
    };
    const tsDef = await fetchTS("false");
    const tsAll = await fetchTS("true");
    console.log("默认排除:", tsDef.map(x => `${x.yearMonth}=${parseFloat(x.val).toFixed(0)}`).join(", "));
    console.log("包含暂停:", tsAll.map(x => `${x.yearMonth}=${parseFloat(x.val).toFixed(0)}`).join(", "));
    const tsDefSum = tsDef.reduce((a, b) => a + parseFloat(b.val), 0);
    const tsAllSum = tsAll.reduce((a, b) => a + parseFloat(b.val), 0);
    console.log("TS默认排除合计:", tsDefSum.toFixed(2), " vs 包含暂停合计:", tsAllSum.toFixed(2));

    console.log("\n✓ 所有查询执行成功，无SQL语法错误");
  } catch (e) {
    console.error("✗ 查询失败:", e.message);
    console.error(e.stack);
  } finally {
    await sequelize.close();
  }
}

test();
