const express = require("express");
const router = express.Router();
const ImportRecord = require("../models/ImportRecord");
const Port = require("../models/Port");
const FruitCategory = require("../models/FruitCategory");
const sequelize = require("../config/database");
const { Op, col, fn } = require("sequelize");

const Policy = require("../models/Policy");
const PolicyPort = require("../models/PolicyPort");
const PolicyCategory = require("../models/PolicyCategory");
const ImportRecordPolicy = require("../models/ImportRecordPolicy");

const { buildCategoryInclude } = require("../utils/queryFilters");
const { getStatusAtDate } = require("../utils/categoryStatus");

function getYearFromYM(ym) {
  return parseInt(ym.substring(0, 4));
}

function subtractYear(ym, years = 1) {
  const year = parseInt(ym.substring(0, 4)) - years;
  const month = ym.substring(5, 7);
  return `${year}-${month}`;
}

function calcYoY(curr, last) {
  if (last === 0) return curr > 0 ? null : 0;
  return parseFloat((((curr - last) / last) * 100).toFixed(2));
}

function buildYearMonthWhere({ yearMonth, startMonth, endMonth }) {
  const where = {};
  if (yearMonth) {
    where.yearMonth = yearMonth;
  } else if (startMonth || endMonth) {
    const ymWhere = {};
    if (startMonth) ymWhere[Op.gte] = startMonth;
    if (endMonth) ymWhere[Op.lte] = endMonth;
    where.yearMonth = ymWhere;
  }
  return where;
}

router.get("/overview", async (req, res) => {
  try {
    const {
      yearMonth,
      startMonth,
      endMonth,
      includeSuspended = "false",
    } = req.query;

    const recordWhere = buildYearMonthWhere({
      yearMonth,
      startMonth,
      endMonth,
    });

    const [portCount, categoryStats, importStats] = await Promise.all([
      Port.count(),
      FruitCategory.findAll({
        attributes: ["status", [fn("COUNT", col("id")), "count"]],
        group: ["status"],
      }),
      ImportRecord.findAll({
        where: recordWhere,
        attributes: [
          [fn("SUM", col("quantity")), "totalQuantity"],
          [fn("SUM", col("value")), "totalValue"],
          [fn("SUM", col("batch_count")), "totalBatches"],
          [fn("COUNT", fn("DISTINCT", col("port_id"))), "activePorts"],
          [fn("COUNT", fn("DISTINCT", col("category_id"))), "activeCategories"],
        ],
        include: [
          buildCategoryInclude({
            includeSuspended,
            attributes: [],
          }),
        ],
        raw: true,
      }),
    ]);

    const statusBreakdown = {};
    for (const s of categoryStats) {
      statusBreakdown[s.status] = parseInt(s.dataValues.count);
    }

    const stats = importStats[0] || {};

    res.json({
      code: 0,
      message: "success",
      data: {
        period: { yearMonth, startMonth, endMonth },
        ports: {
          total: portCount,
          activeInPeriod: parseInt(stats.activePorts) || 0,
        },
        categories: {
          total: Object.values(statusBreakdown).reduce((a, b) => a + b, 0),
          byStatus: statusBreakdown,
          activeInPeriod: parseInt(stats.activeCategories) || 0,
        },
        imports: {
          totalQuantity: parseFloat(stats.totalQuantity) || 0,
          totalValue: parseFloat(stats.totalValue) || 0,
          totalBatches: parseInt(stats.totalBatches) || 0,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/by-port", async (req, res) => {
  try {
    const {
      portId,
      yearMonth,
      startMonth,
      endMonth,
      sourceCountry,
      includeSuspended = "false",
    } = req.query;

    const recordWhere = buildYearMonthWhere({
      yearMonth,
      startMonth,
      endMonth,
    });
    if (portId) recordWhere.portId = portId;

    const categoryInclude = buildCategoryInclude({
      includeSuspended,
      sourceCountry,
      attributes: ["id", "name", "sourceCountry", "status"],
    });

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        "portId",
        [fn("SUM", col("quantity")), "totalQuantity"],
        [fn("SUM", col("value")), "totalValue"],
        [fn("SUM", col("batch_count")), "totalBatches"],
        [fn("COUNT", fn("DISTINCT", col("category_id"))), "categoryCount"],
      ],
      include: [
        categoryInclude,
        {
          model: Port,
          as: "port",
          attributes: ["id", "name", "type", "location"],
        },
      ],
      group: ["port_id"],
      order: [[fn("SUM", col("value")), "DESC"]],
      subQuery: false,
      raw: true,
      nest: true,
    });

    const result = records.map((r) => ({
      port: r.port,
      categoryCount: parseInt(r.categoryCount) || 0,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0,
    }));

    res.json({
      code: 0,
      message: "success",
      data: {
        period: { yearMonth, startMonth, endMonth, sourceCountry },
        list: result,
        total: result.length,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/by-category", async (req, res) => {
  try {
    const {
      categoryId,
      yearMonth,
      startMonth,
      endMonth,
      portId,
      sourceCountry,
      name,
      includeSuspended = "false",
    } = req.query;

    const recordWhere = buildYearMonthWhere({
      yearMonth,
      startMonth,
      endMonth,
    });
    if (portId) recordWhere.portId = portId;

    const categoryAttrs = ["id", "name", "sourceCountry", "firstApprovalDate"];
    const categoryInclude = buildCategoryInclude({
      includeSuspended,
      sourceCountry,
      attributes: categoryAttrs,
    });
    if (categoryId) {
      categoryInclude.where = categoryInclude.where || {};
      categoryInclude.where.id = categoryId;
      categoryInclude.required = true;
    }
    if (name) {
      categoryInclude.where = categoryInclude.where || {};
      categoryInclude.where.name = { [Op.like]: `%${name}%` };
      categoryInclude.required = true;
    }

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        "categoryId",
        [fn("SUM", col("quantity")), "totalQuantity"],
        [fn("SUM", col("value")), "totalValue"],
        [fn("SUM", col("batch_count")), "totalBatches"],
        [fn("COUNT", fn("DISTINCT", col("port_id"))), "portCount"],
      ],
      include: [categoryInclude],
      group: ["category_id"],
      order: [[fn("SUM", col("value")), "DESC"]],
      subQuery: false,
      raw: true,
      nest: true,
    });

    const result = records.map((r) => ({
      category: r.category,
      portCount: parseInt(r.portCount) || 0,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0,
    }));

    res.json({
      code: 0,
      message: "success",
      data: {
        period: { yearMonth, startMonth, endMonth, portId },
        list: result,
        total: result.length,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/by-country", async (req, res) => {
  try {
    const {
      yearMonth,
      startMonth,
      endMonth,
      portId,
      includeSuspended = "false",
    } = req.query;

    const recordWhere = buildYearMonthWhere({
      yearMonth,
      startMonth,
      endMonth,
    });
    if (portId) recordWhere.portId = portId;

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        [fn("SUM", col("quantity")), "totalQuantity"],
        [fn("SUM", col("value")), "totalValue"],
        [fn("SUM", col("batch_count")), "totalBatches"],
        [fn("COUNT", fn("DISTINCT", col("category_id"))), "categoryCount"],
        [fn("COUNT", fn("DISTINCT", col("port_id"))), "portCount"],
      ],
      include: [
        buildCategoryInclude({
          includeSuspended,
          attributes: ["sourceCountry"],
        }),
      ],
      group: ["category.source_country"],
      order: [[fn("SUM", col("value")), "DESC"]],
      subQuery: false,
      raw: true,
      nest: true,
    });

    const result = records.map((r) => ({
      sourceCountry: r.category.sourceCountry,
      categoryCount: parseInt(r.categoryCount) || 0,
      portCount: parseInt(r.portCount) || 0,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0,
    }));

    res.json({
      code: 0,
      message: "success",
      data: {
        period: { yearMonth, startMonth, endMonth, portId },
        list: result,
        total: result.length,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/port/:id/approved-categories", async (req, res) => {
  try {
    const portId = parseInt(req.params.id);
    const port = await Port.findByPk(portId);
    if (!port) {
      return res.status(404).json({ code: 1, message: "口岸不存在" });
    }

    const allCategories = await FruitCategory.findAll();
    const approved = allCategories.filter((cat) => {
      const ids = cat.applicablePortIds || [];
      return ids.includes(portId) && cat.status === "已准入";
    });

    const pending = allCategories.filter((cat) => {
      const ids = cat.applicablePortIds || [];
      return ids.includes(portId) && cat.status === "拟备案";
    });

    const suspended = allCategories.filter((cat) => {
      const ids = cat.applicablePortIds || [];
      return ids.includes(portId) && cat.status === "暂停";
    });

    const countries = new Set(approved.map((c) => c.sourceCountry));

    res.json({
      code: 0,
      message: "success",
      data: {
        port: port.toJSON(),
        summary: {
          totalApplicable: approved.length + pending.length + suspended.length,
          approvedCount: approved.length,
          pendingCount: pending.length,
          suspendedCount: suspended.length,
          sourceCountryCount: countries.size,
        },
        approved: approved.map((c) => ({
          id: c.id,
          name: c.name,
          sourceCountry: c.sourceCountry,
          firstApprovalDate: c.firstApprovalDate,
        })),
        pending: pending.map((c) => ({
          id: c.id,
          name: c.name,
          sourceCountry: c.sourceCountry,
        })),
        suspended: suspended.map((c) => ({
          id: c.id,
          name: c.name,
          sourceCountry: c.sourceCountry,
          suspensionDate: c.suspensionDate,
          suspensionReason: c.suspensionReason,
        })),
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/category/:id/yoy", async (req, res) => {
  try {
    const categoryId = parseInt(req.params.id);
    const { yearMonth, portId, includeSuspended = "false" } = req.query;

    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res
        .status(400)
        .json({ code: 1, message: "请提供有效的yearMonth参数（YYYY-MM格式）" });
    }

    const category = await FruitCategory.findByPk(categoryId);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const currentYM = yearMonth;
    const currentYear = getYearFromYM(currentYM);
    const lastYearYM = subtractYear(currentYM, 1);
    const currentStart = `${currentYear}-01`;
    const lastYear = currentYear - 1;
    const lastYearStart = `${lastYear}-01`;
    const lastYearEnd = `${lastYear}-12`;

    const currentMonthEnd = currentYM;
    const lastYearMonthEnd = lastYearYM;

    const buildWhere = (start, end) => {
      const w = {
        categoryId,
        yearMonth: { [Op.between]: [start, end] },
      };
      if (portId) w.portId = portId;
      return w;
    };

    const fetchSum = async (where) => {
      const result = await ImportRecord.findAll({
        where,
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
        quantity: parseFloat(result[0]?.qty) || 0,
        value: parseFloat(result[0]?.val) || 0,
      };
    };

    const fetchMonthly = async (start, end) => {
      const w = {
        categoryId,
        yearMonth: { [Op.between]: [start, end] },
      };
      if (portId) w.portId = portId;

      const records = await ImportRecord.findAll({
        where: w,
        attributes: [
          "yearMonth",
          [fn("SUM", col("quantity")), "qty"],
          [fn("SUM", col("value")), "val"],
        ],
        include: [
          buildCategoryInclude({
            includeSuspended,
            attributes: [],
          }),
        ],
        group: ["yearMonth"],
        order: [["yearMonth", "ASC"]],
        subQuery: false,
        raw: true,
      });
      return records.map((r) => ({
        yearMonth: r.yearMonth,
        quantity: parseFloat(r.qty) || 0,
        value: parseFloat(r.val) || 0,
      }));
    };

    const [
      currentMonth,
      lastYearMonth,
      currentYTD,
      lastYearYTD,
      currentMonthly,
      lastYearMonthly,
    ] = await Promise.all([
      fetchSum({
        categoryId,
        yearMonth: currentYM,
        ...(portId ? { portId } : {}),
      }),
      fetchSum({
        categoryId,
        yearMonth: lastYearYM,
        ...(portId ? { portId } : {}),
      }),
      fetchSum(buildWhere(currentStart, currentMonthEnd)),
      fetchSum(buildWhere(lastYearStart, lastYearMonthEnd)),
      fetchMonthly(currentStart, currentMonthEnd),
      fetchMonthly(lastYearStart, lastYearMonthEnd),
    ]);

    res.json({
      code: 0,
      message: "success",
      data: {
        category: {
          id: category.id,
          name: category.name,
          sourceCountry: category.sourceCountry,
          status: category.status,
        },
        scope: portId ? { portId } : { allPorts: true },
        monthComparison: {
          currentMonth: currentYM,
          lastYearMonth: lastYearYM,
          current: currentMonth,
          lastYear: lastYearMonth,
          quantityYoY: calcYoY(currentMonth.quantity, lastYearMonth.quantity),
          valueYoY: calcYoY(currentMonth.value, lastYearMonth.value),
        },
        ytdComparison: {
          currentPeriod: `${currentStart} ~ ${currentMonthEnd}`,
          lastYearPeriod: `${lastYearStart} ~ ${lastYearMonthEnd}`,
          current: currentYTD,
          lastYear: lastYearYTD,
          quantityYoY: calcYoY(currentYTD.quantity, lastYearYTD.quantity),
          valueYoY: calcYoY(currentYTD.value, lastYearYTD.value),
        },
        monthlyTrend: {
          currentYear: currentMonthly,
          lastYear: lastYearMonthly,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/time-series", async (req, res) => {
  try {
    const {
      dimension = "month",
      startMonth,
      endMonth,
      portId,
      categoryId,
      sourceCountry,
      includeSuspended = "false",
    } = req.query;

    if (!startMonth || !endMonth) {
      return res
        .status(400)
        .json({ code: 1, message: "请提供startMonth和endMonth参数" });
    }

    const recordWhere = {
      yearMonth: { [Op.between]: [startMonth, endMonth] },
    };
    if (portId) recordWhere.portId = portId;
    if (categoryId) recordWhere.categoryId = categoryId;

    const categoryInclude = buildCategoryInclude({
      includeSuspended,
      sourceCountry,
      attributes: ["sourceCountry"],
    });

    const baseAttrs = [
      [fn("SUM", col("quantity")), "totalQuantity"],
      [fn("SUM", col("value")), "totalValue"],
      [fn("SUM", col("batch_count")), "totalBatches"],
    ];

    let attrs, groupArr, orderArr;

    if (dimension === "month") {
      attrs = ["yearMonth", ...baseAttrs];
      groupArr = ["yearMonth"];
      orderArr = [["yearMonth", "ASC"]];
    } else if (dimension === "year") {
      const yearExpr = sequelize.literal(
        "SUBSTR(`ImportRecord`.`year_month`, 1, 4)",
      );
      attrs = [[yearExpr, "year"], ...baseAttrs];
      groupArr = [yearExpr];
      orderArr = [[yearExpr, "ASC"]];
    } else if (dimension === "quarter") {
      const yearExpr = sequelize.literal(
        "SUBSTR(`ImportRecord`.`year_month`, 1, 4)",
      );
      const qExpr = sequelize.literal(
        "((CAST(SUBSTR(`ImportRecord`.`year_month`, 6, 2) AS INTEGER) - 1) / 3 + 1)",
      );
      attrs = [[yearExpr, "year"], [qExpr, "quarter"], ...baseAttrs];
      groupArr = [yearExpr, qExpr];
      orderArr = [
        [yearExpr, "ASC"],
        [qExpr, "ASC"],
      ];
    }

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: attrs,
      include: [categoryInclude],
      group: groupArr,
      order: orderArr,
      subQuery: false,
      raw: true,
    });

    let result;
    if (dimension === "month") {
      result = records.map((r) => ({
        period: r.yearMonth,
        totalQuantity: parseFloat(r.totalQuantity) || 0,
        totalValue: parseFloat(r.totalValue) || 0,
        totalBatches: parseInt(r.totalBatches) || 0,
      }));
    } else if (dimension === "year") {
      result = records.map((r) => ({
        period: r.year,
        totalQuantity: parseFloat(r.totalQuantity) || 0,
        totalValue: parseFloat(r.totalValue) || 0,
        totalBatches: parseInt(r.totalBatches) || 0,
      }));
    } else {
      result = records.map((r) => ({
        period: `${r.year}Q${r.quarter}`,
        totalQuantity: parseFloat(r.totalQuantity) || 0,
        totalValue: parseFloat(r.totalValue) || 0,
        totalBatches: parseInt(r.totalBatches) || 0,
      }));
    }

    res.json({
      code: 0,
      message: "success",
      data: {
        dimension,
        filters: { portId, categoryId, sourceCountry },
        period: { startMonth, endMonth },
        list: result,
        total: result.length,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/port/:id/ranking", async (req, res) => {
  try {
    const portId = parseInt(req.params.id);
    const {
      yearMonth,
      startMonth,
      endMonth,
      topN = 10,
      sortBy = "value",
      includeSuspended = "false",
    } = req.query;

    const port = await Port.findByPk(portId);
    if (!port) {
      return res.status(404).json({ code: 1, message: "口岸不存在" });
    }

    const recordWhere = { portId };
    Object.assign(
      recordWhere,
      buildYearMonthWhere({ yearMonth, startMonth, endMonth }),
    );
    if (recordWhere.yearMonth === undefined) delete recordWhere.yearMonth;

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        "categoryId",
        [fn("SUM", col("quantity")), "totalQuantity"],
        [fn("SUM", col("value")), "totalValue"],
        [fn("SUM", col("batch_count")), "totalBatches"],
      ],
      include: [
        buildCategoryInclude({
          includeSuspended,
          attributes: ["id", "name", "sourceCountry"],
        }),
      ],
      group: ["category_id"],
      order: [
        [fn("SUM", col(sortBy === "value" ? "value" : "quantity")), "DESC"],
      ],
      subQuery: false,
      limit: parseInt(topN),
      raw: true,
      nest: true,
    });

    let rank = 1;
    const result = records.map((r) => ({
      rank: rank++,
      category: r.category,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0,
    }));

    res.json({
      code: 0,
      message: "success",
      data: {
        port: port.toJSON(),
        period: { yearMonth, startMonth, endMonth },
        sortBy,
        topN: parseInt(topN),
        ranking: result,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/policy-impact/:id", async (req, res) => {
  try {
    const policyId = parseInt(req.params.id);
    const policy = await Policy.findByPk(policyId, {
      include: [
        {
          model: Port,
          as: "ports",
          attributes: ["id", "name", "type"],
          through: { attributes: [] },
        },
        {
          model: FruitCategory,
          as: "categories",
          attributes: ["id", "name", "sourceCountry", "status"],
          through: { attributes: [] },
        },
      ],
    });
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    const effectiveDate = policy.effectiveDate;
    const effectiveYM = effectiveDate.substring(0, 7);
    const effectiveYear = parseInt(effectiveYM.substring(0, 4));
    const effectiveMonth = parseInt(effectiveYM.substring(5, 7));

    const beforeStart = `${effectiveYear - 1}-${String(effectiveMonth).padStart(2, "0")}`;
    const beforeEnd = `${effectiveYear - 1}-12`;
    if (effectiveMonth > 1) {
      beforeEnd;
    }
    const beforeEndAdj =
      effectiveMonth > 1
        ? `${effectiveYear - 1}-${String(effectiveMonth - 1).padStart(2, "0")}`
        : `${effectiveYear - 1}-12`;

    const portIds = policy.ports.map((p) => p.id);
    const categoryIds = policy.categories.map((c) => c.id);

    const beforeStartYM = `${effectiveYear - 1}-${String(effectiveMonth).padStart(2, "0")}`;
    const beforeEndYM =
      effectiveMonth > 1
        ? `${effectiveYear}-${String(effectiveMonth - 1).padStart(2, "0")}`
        : `${effectiveYear - 1}-12`;

    let afterEndYM;
    if (policy.expiryDate) {
      afterEndYM = policy.expiryDate.substring(0, 7);
    } else if (policy.status === "已撤销" && policy.revokedDate) {
      afterEndYM = policy.revokedDate.substring(0, 7);
    } else {
      const now = new Date();
      afterEndYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    }

    const afterStartYM = effectiveYM;
    const { includeSuspended = "false" } = req.query;

    const fetchPeriodSum = async (startYM, endYM) => {
      const where = {
        yearMonth: { [Op.between]: [startYM, endYM] },
      };
      if (portIds.length > 0) where.portId = { [Op.in]: portIds };
      if (categoryIds.length > 0) where.categoryId = { [Op.in]: categoryIds };

      const result = await ImportRecord.findAll({
        where,
        attributes: [
          [fn("SUM", col("quantity")), "totalQuantity"],
          [fn("SUM", col("value")), "totalValue"],
          [fn("SUM", col("batch_count")), "totalBatches"],
          [fn("COUNT", fn("DISTINCT", col("port_id"))), "activePorts"],
          [fn("COUNT", fn("DISTINCT", col("category_id"))), "activeCategories"],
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
        totalQuantity: parseFloat(result[0]?.totalQuantity) || 0,
        totalValue: parseFloat(result[0]?.totalValue) || 0,
        totalBatches: parseInt(result[0]?.totalBatches) || 0,
        activePorts: parseInt(result[0]?.activePorts) || 0,
        activeCategories: parseInt(result[0]?.activeCategories) || 0,
      };
    };

    const fetchMonthlyTrend = async (startYM, endYM) => {
      const where = {
        yearMonth: { [Op.between]: [startYM, endYM] },
      };
      if (portIds.length > 0) where.portId = { [Op.in]: portIds };
      if (categoryIds.length > 0) where.categoryId = { [Op.in]: categoryIds };

      const records = await ImportRecord.findAll({
        where,
        attributes: [
          "yearMonth",
          [fn("SUM", col("quantity")), "totalQuantity"],
          [fn("SUM", col("value")), "totalValue"],
        ],
        include: [
          buildCategoryInclude({
            includeSuspended,
            attributes: [],
          }),
        ],
        group: ["yearMonth"],
        order: [["yearMonth", "ASC"]],
        subQuery: false,
        raw: true,
      });
      return records.map((r) => ({
        yearMonth: r.yearMonth,
        totalQuantity: parseFloat(r.totalQuantity) || 0,
        totalValue: parseFloat(r.totalValue) || 0,
      }));
    };

    const [beforeStats, afterStats, beforeTrend, afterTrend] =
      await Promise.all([
        fetchPeriodSum(beforeStartYM, beforeEndYM),
        fetchPeriodSum(afterStartYM, afterEndYM),
        fetchMonthlyTrend(beforeStartYM, beforeEndYM),
        fetchMonthlyTrend(afterStartYM, afterEndYM),
      ]);

    const hitCount = await ImportRecordPolicy.count({ where: { policyId } });

    const categoriesWithStatus = await Promise.all(
      policy.categories.map(async (c) => {
        const statusAtEffective = await getStatusAtDate(
          c.id,
          policy.effectiveDate,
        );
        return {
          ...c.toJSON(),
          statusAtEffective,
        };
      }),
    );

    const suspendedCategories = categoriesWithStatus.filter(
      (c) => c.statusAtEffective?.status === "暂停",
    );

    res.json({
      code: 0,
      message: "success",
      data: {
        policy: {
          id: policy.id,
          name: policy.name,
          type: policy.type,
          status: policy.status,
          effectiveDate: policy.effectiveDate,
          expiryDate: policy.expiryDate,
          impactLevel: policy.impactLevel,
        },
        affectedScope: {
          portCount: portIds.length,
          ports: policy.ports,
          categoryCount: categoryIds.length,
          categories: categoriesWithStatus,
          suspendedCategoryCount: suspendedCategories.length,
          suspendedCategories: suspendedCategories.map((c) => ({
            id: c.id,
            name: c.name,
            sourceCountry: c.sourceCountry,
            statusAtEffective: c.statusAtEffective,
          })),
        },
        beforePolicy: {
          period: `${beforeStartYM} ~ ${beforeEndYM}`,
          ...beforeStats,
        },
        afterPolicy: {
          period: `${afterStartYM} ~ ${afterEndYM}`,
          ...afterStats,
        },
        comparison: {
          quantityChange: parseFloat(
            (afterStats.totalQuantity - beforeStats.totalQuantity).toFixed(2),
          ),
          quantityYoY: calcYoY(
            afterStats.totalQuantity,
            beforeStats.totalQuantity,
          ),
          valueChange: parseFloat(
            (afterStats.totalValue - beforeStats.totalValue).toFixed(2),
          ),
          valueYoY: calcYoY(afterStats.totalValue, beforeStats.totalValue),
          batchChange: afterStats.totalBatches - beforeStats.totalBatches,
          activePortChange: afterStats.activePorts - beforeStats.activePorts,
          activeCategoryChange:
            afterStats.activeCategories - beforeStats.activeCategories,
        },
        monthlyTrend: {
          before: beforeTrend,
          after: afterTrend,
        },
        hitRecordCount: hitCount,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/policy-overview", async (req, res) => {
  try {
    const { status, type } = req.query;

    const policyWhere = {};
    if (status) policyWhere.status = status;
    if (type) policyWhere.type = type;

    const policies = await Policy.findAll({
      where: policyWhere,
      include: [
        {
          model: Port,
          as: "ports",
          attributes: ["id", "name"],
          through: { attributes: [] },
        },
        {
          model: FruitCategory,
          as: "categories",
          attributes: ["id", "name", "sourceCountry", "status"],
          through: { attributes: [] },
        },
      ],
      order: [["effectiveDate", "DESC"]],
    });

    const activePolicies = policies.filter((p) => p.status === "生效中");
    const expiredPolicies = policies.filter((p) => p.status === "已到期");
    const revokedPolicies = policies.filter((p) => p.status === "已撤销");

    const allSuspendedCategoryIds = new Set();
    const suspendedByPolicy = [];

    for (const policy of policies) {
      const suspended = [];
      for (const cat of policy.categories) {
        const statusAtEffective = await getStatusAtDate(
          cat.id,
          policy.effectiveDate,
        );
        if (statusAtEffective?.status === "暂停") {
          suspended.push(cat);
          allSuspendedCategoryIds.add(cat.id);
        }
      }
      if (suspended.length > 0) {
        suspendedByPolicy.push({
          policyId: policy.id,
          policyName: policy.name,
          suspendedCount: suspended.length,
          categories: suspended.map((c) => ({
            id: c.id,
            name: c.name,
            sourceCountry: c.sourceCountry,
          })),
        });
      }
    }

    const hitCounts = await ImportRecordPolicy.findAll({
      attributes: ["policyId", [fn("COUNT", col("id")), "hitCount"]],
      group: ["policyId"],
      raw: true,
    });
    const hitCountMap = {};
    for (const hc of hitCounts) {
      hitCountMap[hc.policyId] = parseInt(hc.hitCount);
    }

    const summary = await Promise.all(
      policies.map(async (p) => {
        let suspendedCount = 0;
        for (const cat of p.categories) {
          const statusAtEffective = await getStatusAtDate(
            cat.id,
            p.effectiveDate,
          );
          if (statusAtEffective?.status === "暂停") {
            suspendedCount++;
          }
        }
        return {
          id: p.id,
          name: p.name,
          type: p.type,
          status: p.status,
          effectiveDate: p.effectiveDate,
          expiryDate: p.expiryDate,
          impactLevel: p.impactLevel,
          affectedPortCount: p.ports.length,
          affectedCategoryCount: p.categories.length,
          suspendedCategoryCount: suspendedCount,
          hitRecordCount: hitCountMap[p.id] || 0,
        };
      }),
    );

    res.json({
      code: 0,
      message: "success",
      data: {
        totalPolicies: policies.length,
        byStatus: {
          active: activePolicies.length,
          expired: expiredPolicies.length,
          revoked: revokedPolicies.length,
        },
        totalSuspendedCategories: allSuspendedCategoryIds.size,
        suspendedByPolicy,
        policies: summary,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/policy-yoy/:id", async (req, res) => {
  try {
    const policyId = parseInt(req.params.id);
    const { yearMonth, includeSuspended = "false" } = req.query;

    const policy = await Policy.findByPk(policyId, {
      include: [
        {
          model: Port,
          as: "ports",
          attributes: ["id"],
          through: { attributes: [] },
        },
        {
          model: FruitCategory,
          as: "categories",
          attributes: ["id"],
          through: { attributes: [] },
        },
      ],
    });
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    const checkYM = yearMonth || new Date().toISOString().substring(0, 7);
    const currentYear = parseInt(checkYM.substring(0, 4));
    const currentMonth = checkYM.substring(5, 7);

    const portIds = policy.ports.map((p) => p.id);
    const categoryIds = policy.categories.map((c) => c.id);

    const buildBaseWhere = () => {
      const w = {};
      if (portIds.length > 0) w.portId = { [Op.in]: portIds };
      if (categoryIds.length > 0) w.categoryId = { [Op.in]: categoryIds };
      return w;
    };

    const currentYTDStart = `${currentYear}-01`;
    const currentYTDEnd = checkYM;
    const lastYearYTDStart = `${currentYear - 1}-01`;
    const lastYearYTDEnd = `${currentYear - 1}-${currentMonth}`;

    const fetchSum = async (startYM, endYM) => {
      const where = {
        ...buildBaseWhere(),
        yearMonth: { [Op.between]: [startYM, endYM] },
      };
      const result = await ImportRecord.findAll({
        where,
        attributes: [
          [fn("SUM", col("quantity")), "qty"],
          [fn("SUM", col("value")), "val"],
          [fn("SUM", col("batch_count")), "batches"],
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
        quantity: parseFloat(result[0]?.qty) || 0,
        value: parseFloat(result[0]?.val) || 0,
        batches: parseInt(result[0]?.batches) || 0,
      };
    };

    const fetchMonthly = async (startYM, endYM) => {
      const where = {
        ...buildBaseWhere(),
        yearMonth: { [Op.between]: [startYM, endYM] },
      };
      const records = await ImportRecord.findAll({
        where,
        attributes: [
          "yearMonth",
          [fn("SUM", col("quantity")), "qty"],
          [fn("SUM", col("value")), "val"],
        ],
        include: [
          buildCategoryInclude({
            includeSuspended,
            attributes: [],
          }),
        ],
        group: ["yearMonth"],
        order: [["yearMonth", "ASC"]],
        subQuery: false,
        raw: true,
      });
      return records.map((r) => ({
        yearMonth: r.yearMonth,
        quantity: parseFloat(r.qty) || 0,
        value: parseFloat(r.val) || 0,
      }));
    };

    const [
      currentMonthData,
      lastYearMonthData,
      currentYTD,
      lastYearYTD,
      currentMonthly,
      lastYearMonthly,
    ] = await Promise.all([
      fetchSum(checkYM, checkYM),
      fetchSum(
        `${currentYear - 1}-${currentMonth}`,
        `${currentYear - 1}-${currentMonth}`,
      ),
      fetchSum(currentYTDStart, currentYTDEnd),
      fetchSum(lastYearYTDStart, lastYearYTDEnd),
      fetchMonthly(currentYTDStart, currentYTDEnd),
      fetchMonthly(lastYearYTDStart, lastYearYTDEnd),
    ]);

    res.json({
      code: 0,
      message: "success",
      data: {
        policy: {
          id: policy.id,
          name: policy.name,
          type: policy.type,
          status: policy.status,
          effectiveDate: policy.effectiveDate,
          expiryDate: policy.expiryDate,
        },
        scope: {
          portCount: portIds.length,
          categoryCount: categoryIds.length,
        },
        monthComparison: {
          currentMonth: checkYM,
          lastYearMonth: `${currentYear - 1}-${currentMonth}`,
          current: currentMonthData,
          lastYear: lastYearMonthData,
          quantityYoY: calcYoY(
            currentMonthData.quantity,
            lastYearMonthData.quantity,
          ),
          valueYoY: calcYoY(currentMonthData.value, lastYearMonthData.value),
        },
        ytdComparison: {
          currentPeriod: `${currentYTDStart} ~ ${currentYTDEnd}`,
          lastYearPeriod: `${lastYearYTDStart} ~ ${lastYearYTDEnd}`,
          current: currentYTD,
          lastYear: lastYearYTD,
          quantityYoY: calcYoY(currentYTD.quantity, lastYearYTD.quantity),
          valueYoY: calcYoY(currentYTD.value, lastYearYTD.value),
        },
        monthlyTrend: {
          currentYear: currentMonthly,
          lastYear: lastYearMonthly,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

module.exports = router;
