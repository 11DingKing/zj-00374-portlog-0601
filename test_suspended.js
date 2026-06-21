const { ImportRecord, FruitCategory, sequelize } = require("./models");
const { Op, col, fn } = require("sequelize");
const { buildCategoryInclude } = require("./utils/queryFilters");

async function test() {
  try {
    const susCats = await FruitCategory.findAll({
      where: { status: "暂停" },
      attributes: ["id", "name", "suspensionDate"],
      raw: true,
    });
    console.log("暂停品类:", susCats);
    const susIds = susCats.map((c) => c.id);
    const susMap = {};
    susCats.forEach((c) => (susMap[c.id] = c));

    console.log(
      "\n========== 暂停品类 进口记录 全量明细（includeSuspended=true） ==========",
    );
    const allSusRecords = await ImportRecord.findAll({
      where: { categoryId: { [Op.in]: susIds } },
      attributes: ["id", "portId", "yearMonth", "quantity", "value"],
      include: [
        {
          model: FruitCategory,
          as: "category",
          attributes: ["id", "name", "status", "suspensionDate"],
        },
      ],
      order: [
        ["categoryId", "ASC"],
        ["yearMonth", "ASC"],
      ],
      raw: true,
      nest: true,
    });
    console.log("暂停品类总记录数:", allSusRecords.length);
    allSusRecords.forEach((r) => {
      const sd = r.category.suspensionDate?.substring(0, 7);
      const shouldExclude = sd && r.yearMonth >= sd;
      console.log(
        `  id=${r.id} cat=${r.category.name} ym=${r.yearMonth} val=${r.value} susYM=${sd || "-"} exclude=${shouldExclude}`,
      );
    });

    console.log(
      "\n========== A. 手动在 JS 层过滤 统计 应该被排除的记录 ==========",
    );
    const shouldKeepJS = allSusRecords.filter((r) => {
      const sd = r.category.suspensionDate?.substring(0, 7);
      return !sd || r.yearMonth < sd;
    });
    const shouldExcludeJS = allSusRecords.filter((r) => {
      const sd = r.category.suspensionDate?.substring(0, 7);
      return !!sd && r.yearMonth >= sd;
    });
    console.log(
      "JS层：应保留数=",
      shouldKeepJS.length,
      " 应排除数=",
      shouldExcludeJS.length,
      " 合计=",
      shouldKeepJS.length + shouldExcludeJS.length,
    );
    const keepSum = shouldKeepJS.reduce((a, b) => a + parseFloat(b.value), 0);
    const exclSum = shouldExcludeJS.reduce(
      (a, b) => a + parseFloat(b.value),
      0,
    );
    console.log(
      "JS层：应保留value合计=",
      keepSum.toFixed(2),
      " 应排除value合计=",
      exclSum.toFixed(2),
    );
    shouldExcludeJS.forEach((r) =>
      console.log(
        `  排除的：cat=${r.category.name} ym=${r.yearMonth} val=${r.value} sus=${r.category.suspensionDate?.substring(0, 7)}`,
      ),
    );

    console.log(
      "\n========== B. SQL层 查询 暂停品类 INNER JOIN + 过滤条件 ==========",
    );
    const filteredSus = await ImportRecord.findAll({
      where: { categoryId: { [Op.in]: susIds } },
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
    console.log(
      "SQL层过滤后记录数:",
      filteredSus.length,
      "(应等于应保留数=",
      shouldKeepJS.length,
      ")",
      filteredSus.length === shouldKeepJS.length ? "✓ 一致" : "✗ 不一致",
    );
    const filteredSum = filteredSus.reduce(
      (a, b) => a + parseFloat(b.value),
      0,
    );
    console.log(
      "SQL层过滤后value合计=",
      filteredSum.toFixed(2),
      "(应=",
      keepSum.toFixed(2),
      ")",
      Math.abs(filteredSum - keepSum) < 0.01 ? "✓ 一致" : "✗ 不一致",
    );

    console.log(
      "\n========== C. findAndCountAll 分页总数 vs 实际列表数 ==========",
    );
    const { count, rows } = await ImportRecord.findAndCountAll({
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id", "name", "status", "suspensionDate"],
        }),
      ],
      subQuery: false,
      offset: 0,
      limit: 20,
    });
    console.log("findAndCountAll count (总数):", count);
    console.log("返回rows数:", rows.length);
    const filteredIds = new Set(filteredSus.map((r) => r.id));
    const normalCount = await ImportRecord.count();
    const expectedTotal = normalCount - shouldExcludeJS.length;
    console.log(
      "全量总记录数:",
      normalCount,
      " 预期(全量-排除数):",
      expectedTotal,
    );
    console.log(
      "count === expectedTotal?",
      count === expectedTotal
        ? "✓ 一致"
        : `✗ 不一致 count=${count} expected=${expectedTotal}`,
    );

    console.log(
      "\n========== D. 按日期范围查（含暂停前后月份）多月份验证 ==========",
    );
    const rangeStart = "2023-06";
    const rangeEnd = "2024-06";
    const rangeAll = await ImportRecord.findAll({
      where: {
        yearMonth: { [Op.between]: [rangeStart, rangeEnd] },
        categoryId: { [Op.in]: susIds },
      },
      attributes: ["id", "yearMonth", "value"],
      include: [
        {
          model: FruitCategory,
          as: "category",
          attributes: ["id", "name", "suspensionDate"],
        },
      ],
      raw: true,
      nest: true,
    });
    console.log(
      `${rangeStart}~${rangeEnd} 暂停品类全量记录：`,
      rangeAll.length,
      "条",
    );
    rangeAll.forEach((r) => {
      const sd = r.category.suspensionDate?.substring(0, 7);
      const exc = sd && r.yearMonth >= sd;
      console.log(
        `  ${r.category.name} ym=${r.yearMonth} sus=${sd || "-"} exc=${exc}`,
      );
    });

    const rangeFiltered = await ImportRecord.findAndCountAll({
      where: {
        yearMonth: { [Op.between]: [rangeStart, rangeEnd] },
      },
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id", "name", "status", "suspensionDate"],
        }),
      ],
      subQuery: false,
    });
    console.log(
      "\n同一范围（默认排除过滤） count:",
      rangeFiltered.count,
      "  rows数:",
      rangeFiltered.rows.length,
    );
    const rangeBad = rangeFiltered.rows.filter((r) => {
      if (r.category?.status !== "暂停" || !r.category.suspensionDate)
        return false;
      const sd = r.category.suspensionDate.substring(0, 7);
      return r.yearMonth >= sd;
    });
    console.log(
      "返回rows中仍然存在应排除的暂停记录数:",
      rangeBad.length,
      rangeBad.length === 0 ? "✓ 全部正确过滤" : "✗ 存在漏过滤",
    );

    console.log(
      "\n========== E. 统计口径一致性：列表 vs overview vs by-category vs time-series ==========",
    );
    const ym = "2024-06";
    const listVal = await ImportRecord.sum("value", {
      where: { yearMonth: ym },
      include: [
        buildCategoryInclude({ includeSuspended: "false", attributes: [] }),
      ],
    });
    const overviewData = await ImportRecord.findAll({
      where: { yearMonth: ym },
      attributes: [[fn("SUM", col("value")), "v"]],
      include: [
        buildCategoryInclude({ includeSuspended: "false", attributes: [] }),
      ],
      raw: true,
    });
    const byCatData = await ImportRecord.findAll({
      where: { yearMonth: ym },
      attributes: [[fn("SUM", col("value")), "v"]],
      include: [
        buildCategoryInclude({
          includeSuspended: "false",
          attributes: ["id"],
        }),
      ],
      group: ["category_id"],
      subQuery: false,
      raw: true,
    });
    const tsData = await ImportRecord.findAll({
      where: { yearMonth: ym },
      attributes: [[fn("SUM", col("value")), "v"]],
      include: [
        buildCategoryInclude({ includeSuspended: "false", attributes: [] }),
      ],
      group: [col("ImportRecord.year_month")],
      subQuery: false,
      raw: true,
    });
    const byCatSum = byCatData.reduce((a, b) => a + parseFloat(b.v || 0), 0);
    console.log("月份:", ym);
    console.log("  列表SUM(value):", parseFloat(listVal || 0).toFixed(2));
    console.log(
      "  overview SUM(value):",
      parseFloat(overviewData[0]?.v || 0).toFixed(2),
    );
    console.log("  by-category 汇总:", byCatSum.toFixed(2));
    console.log(
      "  time-series month:",
      parseFloat(tsData[0]?.v || 0).toFixed(2),
    );
    const vals = [
      parseFloat(listVal || 0),
      parseFloat(overviewData[0]?.v || 0),
      byCatSum,
      parseFloat(tsData[0]?.v || 0),
    ];
    const allSame = vals.every((v) => Math.abs(v - vals[0]) < 0.01);
    console.log("  四个口径一致?", allSame ? "✓ 完全一致" : "✗ 有差异", vals);

    console.log("\n========== F. includeSuspended=true vs false ==========");
    const [cntInclude, cntExclude] = await Promise.all([
      ImportRecord.count({
        include: [
          buildCategoryInclude({
            includeSuspended: "true",
            attributes: [],
          }),
        ],
      }),
      ImportRecord.count({
        include: [
          buildCategoryInclude({
            includeSuspended: "false",
            attributes: [],
          }),
        ],
      }),
    ]);
    console.log("includeSuspended=true 总数:", cntInclude);
    console.log("includeSuspended=false 总数:", cntExclude);
    console.log(
      "差值:",
      cntInclude - cntExclude,
      "(应=",
      shouldExcludeJS.length,
      ")",
      cntInclude - cntExclude === shouldExcludeJS.length
        ? "✓ 一致"
        : "✗ 不一致",
    );
  } catch (e) {
    console.error("✗ 测试失败:", e.message);
    console.error(e.stack);
  } finally {
    await sequelize.close();
  }
}

test();
