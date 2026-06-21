const { ImportRecord, FruitCategory, Port, sequelize } = require("./models");
const { Op, col, fn } = require("sequelize");
const { buildCategoryInclude } = require("./utils/queryFilters");

async function insertTestRecords() {
  console.log("========== 插入应被排除的测试记录 ==========");

  const aPort = await Port.findOne({ attributes: ["id"] });
  const portId = aPort.id;

  const pineapple = await FruitCategory.findOne({
    where: { name: "菠萝", sourceCountry: "越南", status: "暂停" },
  });
  const pomelo = await FruitCategory.findOne({
    where: { name: "柚子", sourceCountry: "越南", status: "暂停" },
  });
  console.log(
    "菠萝(id=%s sus=%s)  柚子(id=%s sus=%s)",
    pineapple?.id,
    pineapple?.suspensionDate,
    pomelo?.id,
    pomelo?.suspensionDate,
  );

  const testData = [
    { portId, categoryId: pineapple.id, yearMonth: "2023-09", quantity: 10, value: 5000, batchCount: 2 },
    { portId, categoryId: pineapple.id, yearMonth: "2024-03", quantity: 10, value: 6000, batchCount: 2 },
    { portId, categoryId: pineapple.id, yearMonth: "2024-06", quantity: 10, value: 7000, batchCount: 2 },
    { portId, categoryId: pomelo.id, yearMonth: "2024-02", quantity: 10, value: 8000, batchCount: 2 },
    { portId, categoryId: pomelo.id, yearMonth: "2024-06", quantity: 10, value: 9000, batchCount: 2 },
    { portId, categoryId: pomelo.id, yearMonth: "2025-01", quantity: 10, value: 10000, batchCount: 2 },
  ];

  for (const d of testData) {
    try {
      await ImportRecord.findOrCreate({
        where: {
          portId: d.portId,
          categoryId: d.categoryId,
          yearMonth: d.yearMonth,
        },
        defaults: d,
      });
    } catch (e) {
      console.log("  跳过(重复):", d.yearMonth, d.categoryId);
    }
  }
  console.log("插入完成 ✓");
  return { pineappleId: pineapple.id, pomeloId: pomelo.id, portId };
}

async function test() {
  try {
    const { pineappleId, pomeloId } = await insertTestRecords();

    console.log(
      "\n========== A. 暂停品类全量记录（含应排除的） ==========",
    );
    const allSus = await ImportRecord.findAll({
      where: { categoryId: { [Op.in]: [pineappleId, pomeloId] } },
      attributes: ["id", "yearMonth", "value"],
      include: [
        {
          model: FruitCategory,
          as: "category",
          attributes: ["id", "name", "suspensionDate"],
        },
      ],
      order: [
        ["categoryId", "ASC"],
        ["yearMonth", "ASC"],
      ],
      raw: true,
      nest: true,
    });
    let shouldExcludeCount = 0;
    let excludeValue = 0;
    let keepValue = 0;
    allSus.forEach((r) => {
      const sd = r.category.suspensionDate?.substring(0, 7);
      const exc = !!sd && r.yearMonth >= sd;
      if (exc) {
        shouldExcludeCount++;
        excludeValue += parseFloat(r.value);
      } else {
        keepValue += parseFloat(r.value);
      }
      console.log(
        `  ${r.category.name} ym=${r.yearMonth} sus=${sd} exc=${exc} val=${r.value}`,
      );
    });
    console.log(
      `\n应排除: ${shouldExcludeCount}条  value=%.2f`,
      excludeValue,
    );
    console.log(`应保留: ${allSus.length - shouldExcludeCount}条  value=%.2f`, keepValue);

    console.log(
      "\n========== B. SQL层过滤（默认排除）验证 ==========",
    );
    const filtered = await ImportRecord.findAll({
      where: { categoryId: { [Op.in]: [pineappleId, pomeloId] } },
      attributes: ["id", "yearMonth", "value"],
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id", "name", "suspensionDate"],
        }),
      ],
      order: [
        ["categoryId", "ASC"],
        ["yearMonth", "ASC"],
      ],
      subQuery: false,
      raw: true,
      nest: true,
    });
    console.log("SQL过滤后:", filtered.length, "条");
    let badCount = 0;
    filtered.forEach((r) => {
      const sd = r.category?.suspensionDate?.substring(0, 7);
      const shouldEx = !!sd && r.yearMonth >= sd;
      if (shouldEx) {
        badCount++;
        console.log(`  !! 漏过滤: ${r.category.name} ym=${r.yearMonth} sus=${sd}`);
      }
    });
    console.log(
      "漏过滤数量:",
      badCount,
      badCount === 0 ? "✓ 全部正确" : "✗ 有漏过滤",
    );
    const fSum = filtered.reduce((a, b) => a + parseFloat(b.value), 0);
    console.log(
      "过滤后value合计=%.2f  应保留=%.2f  差值=%.2f",
      fSum,
      keepValue,
      fSum - keepValue,
    );

    console.log(
      "\n========== C. findAndCountAll：分页总数 == 过滤后真实总数 ==========",
    );
    const { count, rows } = await ImportRecord.findAndCountAll({
      where: { categoryId: { [Op.in]: [pineappleId, pomeloId] } },
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id", "name"],
        }),
      ],
      subQuery: false,
      limit: 5,
    });
    console.log(
      `count=${count}  rows.length=${rows.length}  expected=${allSus.length - shouldExcludeCount}`,
    );
    console.log(
      "  总数正确?",
      count === allSus.length - shouldExcludeCount ? "✓" : "✗",
      "  分页正确?",
      rows.length === Math.min(5, count) ? "✓" : "✗",
    );

    console.log(
      "\n========== D. 多月份区间查询（每条记录用自己的月份判断） ==========",
    );
    const rangeStart = "2023-06";
    const rangeEnd = "2025-06";
    const rangeFiltered = await ImportRecord.findAndCountAll({
      where: {
        yearMonth: { [Op.between]: [rangeStart, rangeEnd] },
        categoryId: { [Op.in]: [pineappleId, pomeloId] },
      },
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id", "name", "suspensionDate"],
        }),
      ],
      subQuery: false,
    });
    let leaksInRange = 0;
    rangeFiltered.rows.forEach((r) => {
      const sd = r.category?.suspensionDate?.substring(0, 7);
      if (sd && r.yearMonth >= sd) {
        leaksInRange++;
        console.log(`  !! 漏: ${r.category.name} ym=${r.yearMonth} sus=${sd}`);
      }
    });
    console.log(
      "范围总数(count):",
      rangeFiltered.count,
      "  返回rows:",
      rangeFiltered.rows.length,
      "  漏过滤:",
      leaksInRange,
      leaksInRange === 0 ? "✓" : "✗",
    );

    console.log(
      "\n========== E. includeSuspended true vs false 差值一致 ==========",
    );
    const [cntTrue, cntFalse] = await Promise.all([
      ImportRecord.count({
        where: { categoryId: { [Op.in]: [pineappleId, pomeloId] } },
        include: [buildCategoryInclude({ includeSuspended: "true", attributes: [] })],
      }),
      ImportRecord.count({
        where: { categoryId: { [Op.in]: [pineappleId, pomeloId] } },
        include: [buildCategoryInclude({ includeSuspended: "false", attributes: [] })],
      }),
    ]);
    console.log(
      `includeSuspended=true: ${cntTrue}条  false: ${cntFalse}条  差值=${cntTrue - cntFalse}  应=${shouldExcludeCount}`,
    );
    console.log(
      "  差值正确?",
      cntTrue - cntFalse === shouldExcludeCount ? "✓" : "✗",
    );

    console.log(
      "\n========== F. 统计口径：列表 / SUM / GROUP BY 月份 / GROUP BY 品类 一致 ==========",
    );
    const ym = "2024-06";
    const vList = await ImportRecord.sum("value", {
      where: { yearMonth: ym },
      include: [buildCategoryInclude({ includeSuspended: "false", attributes: [] })],
    });
    const vTotal = parseFloat(vList || 0);
    console.log("月份:", ym, " 列表SUM(value)=%.2f", vTotal);

    const vOverview = (
      await ImportRecord.findAll({
        where: { yearMonth: ym },
        attributes: [[fn("SUM", col("value")), "v"]],
        include: [buildCategoryInclude({ includeSuspended: "false", attributes: [] })],
        raw: true,
      })
    )[0]?.v;
    console.log("  overview SUM=%.2f", parseFloat(vOverview || 0));

    const byCatRows = await ImportRecord.findAll({
      where: { yearMonth: ym },
      attributes: [[fn("SUM", col("value")), "v"]],
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id"],
        }),
      ],
      group: [col("category.id")],
      subQuery: false,
      raw: true,
    });
    const vByCat = byCatRows.reduce((a, b) => a + parseFloat(b.v || 0), 0);
    console.log("  by-category汇总=%.2f", vByCat);

    const tsRows = await ImportRecord.findAll({
      where: { yearMonth: ym },
      attributes: [[fn("SUM", col("value")), "v"]],
      include: [buildCategoryInclude({ includeSuspended: "false", attributes: [] })],
      group: [col("ImportRecord.year_month")],
      subQuery: false,
      raw: true,
    });
    const vTs = parseFloat(tsRows[0]?.v || 0);
    console.log("  time-series月=%.2f", vTs);

    const vals = [vTotal, parseFloat(vOverview || 0), vByCat, vTs];
    const maxD = Math.max(...vals) - Math.min(...vals);
    console.log(
      "  四个口径：",
      vals.map((v) => v.toFixed(2)),
      maxD < 0.01 ? "✓ 完全一致" : "✗ 有差异 (max " + maxD.toFixed(2) + ")",
    );

    console.log(
      "\n========== G. 同比统计（category/:id/yoy风格）默认 vs includeSuspended ==========",
    );
    const fetchYTD = async (catId, endYM, suspended) => {
      const start = endYM.substring(0, 4) + "-01";
      const r = await ImportRecord.findAll({
        where: {
          categoryId: catId,
          yearMonth: { [Op.between]: [start, endYM] },
        },
        attributes: [[fn("SUM", col("value")), "v"]],
        include: [buildCategoryInclude({ includeSuspended: suspended, attributes: [] })],
        raw: true,
      });
      return parseFloat(r[0]?.v || 0);
    };
    const ytdDefault = await fetchYTD(pomeloId, "2024-06", "false");
    const ytdAll = await fetchYTD(pomeloId, "2024-06", "true");
    console.log(
      "柚子 YTD 2024-01~2024-06  默认排除=%.2f  全量=%.2f  差值=%.2f",
      ytdDefault,
      ytdAll,
      ytdAll - ytdDefault,
    );
    const expectedDiff = 8000 + 9000;
    console.log(
      "  差值应为柚子2024-02(8000)+2024-06(9000) =",
      expectedDiff,
      ytdAll - ytdDefault === expectedDiff ? "✓ 正确" : "✗ 错误",
    );

    console.log("\n========== ✓ 全部测试完成 ==========");
  } catch (e) {
    console.error("✗ 测试失败:", e.message);
    console.error(e.stack);
  } finally {
    await sequelize.close();
  }
}

test();
