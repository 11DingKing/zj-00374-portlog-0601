const { FruitCategory, ImportRecord, sequelize } = require("./models");
const { Op, col, fn } = require("sequelize");
const { buildCategoryValidityFilter, buildCategoryInclude } = require("./utils/queryFilters");

async function test() {
  try {
    console.log("========== 暂停品类数据检查 ==========");
    const cats = await FruitCategory.findAll({
      attributes: ["id", "name", "status", "suspensionDate", "sourceCountry"],
      raw: true,
    });
    console.log("所有品类数:", cats.length);
    const suspended = cats.filter((c) => c.status === "暂停");
    console.log("暂停品类数:", suspended.length);
    suspended.forEach((c) => console.log("  ", c));

    console.log(
      "\n========== buildCategoryValidityFilter('false') 返回值 ==========",
    );
    const f1 = buildCategoryValidityFilter("false");
    console.log("返回:", f1);
    console.log("typeof:", typeof f1);
    console.log("Op.or keys:", f1?.[Op.or] ? "存在" : "不存在");
    if (f1?.[Op.or]) {
      f1[Op.or].forEach((item, i) => console.log(`  OR[${i}]:`, JSON.stringify(item).substring(0, 100)));
    }

    console.log(
      "\n========== buildCategoryInclude('false') where 检查 ==========",
    );
    const ci = buildCategoryInclude({ includeSuspended: "false", attributes: [] });
    console.log("where存在?", !!ci.where);
    console.log("required:", ci.required);
    if (ci.where) {
      console.log("where keys:", Object.keys(ci.where));
      console.log(
        "where Op.or 长度:",
        ci.where[Op.or]?.length || "无Op.or",
      );
    }

    console.log(
      "\n========== 检查 暂停品类 各月份记录 ==========",
    );
    if (suspended.length > 0) {
      const susIds = suspended.map((c) => c.id);
      console.log("暂停品类ID:", susIds);
      const records = await ImportRecord.findAll({
        where: { categoryId: { [Op.in]: susIds } },
        attributes: ["id", "yearMonth", "value"],
        include: [
          {
            model: FruitCategory,
            as: "category",
            attributes: ["id", "name", "status", "suspensionDate"],
          },
        ],
        order: [["yearMonth", "ASC"]],
        raw: true,
        nest: true,
      });
      console.log("暂停品类进口记录数:", records.length);
      records.slice(0, 10).forEach((r) => {
        const sd = r.category.suspensionDate?.substring(0, 7) || "-";
        const excluded =
          r.category.status === "暂停" &&
          r.category.suspensionDate &&
          r.yearMonth >= sd;
        console.log(
          `  ym=${r.yearMonth} cat=${r.category.name} val=${r.value} susDate=${sd} 应排除?=${excluded}`,
        );
      });

      console.log(
        "\n========== 手动SQL验证：带条件过滤 vs 全量 ==========",
      );
      const totalAll = await ImportRecord.count({
        where: { categoryId: { [Op.in]: susIds } },
      });
      console.log("暂停品类记录总数(全量):", totalAll);

      const totalFiltered = await ImportRecord.count({
        where: { categoryId: { [Op.in]: susIds } },
        include: [
          {
            model: FruitCategory,
            as: "category",
            attributes: [],
            where: buildCategoryValidityFilter("false"),
            required: true,
          },
        ],
      });
      console.log(
        "暂停品类记录数(应用过滤后):",
        totalFiltered,
        " 被排除数:",
        totalAll - totalFiltered,
      );
    } else {
      console.log("⚠ 数据中没有暂停品类，无法验证过滤效果。让我们看看所有记录中status分布:");
      const byStatus = {};
      for (const c of cats) byStatus[c.status] = (byStatus[c.status] || 0) + 1;
      console.log("状态分布:", byStatus);
    }

    console.log(
      "\n========== 手动 INNER JOIN 验证条件 ==========",
    );
    const [results] = await sequelize.query(
      `
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN fc.status != '暂停' OR fc.suspension_date IS NULL OR strftime('%Y-%m', fc.suspension_date) > ir.year_month THEN 1 ELSE 0 END) as valid,
        SUM(CASE WHEN fc.status = '暂停' AND fc.suspension_date IS NOT NULL AND strftime('%Y-%m', fc.suspension_date) <= ir.year_month THEN 1 ELSE 0 END) as excluded
      FROM import_records ir
      JOIN fruit_categories fc ON ir.category_id = fc.id
      `,
      { type: sequelize.QueryTypes.SELECT },
    );
    console.log("SQL原始统计:", results);
    console.log(
      "验证: total = valid + excluded ?",
      parseInt(results.total) ===
        parseInt(results.valid) + parseInt(results.excluded),
    );
  } catch (e) {
    console.error("✗ 失败:", e.message);
    console.error(e.stack);
  } finally {
    await sequelize.close();
  }
}

test();
