const express = require("express");
const router = express.Router();
const sequelize = require("../config/database");
const { Op, col, fn } = require("sequelize");

const ImportRecord = require("../models/ImportRecord");
const Port = require("../models/Port");
const FruitCategory = require("../models/FruitCategory");
const Policy = require("../models/Policy");
const ImportRecordPolicy = require("../models/ImportRecordPolicy");

const {
  ERROR_MESSAGES,
  FIELD_NAMES,
  normalizeMonthRange,
  buildMonthBetween,
  buildCategoryInclude,
  buildPortInclude,
  buildQueryCriteria,
  buildAggregationAttributes,
  parseRawAggregation,
  successResponse,
  handleRouteError,
  createError,
  getYearFromYM,
  subtractYear,
  calcYoY,
} = require("../utils/recordQuery");

const { getStatusAtDate } = require("../utils/categoryStatus");

router.get("/overview", async (req, res) => {
  try {
    const { yearMonth, startMonth, endMonth, includeSuspended = "false" } =
      req.query;

    const criteria = await buildQueryCriteria({
      yearMonth,
      startMonth,
      endMonth,
      includeSuspended,
    });

    const [portCount, categoryStats, importStats] = await Promise.all([
      Port.count(),
      FruitCategory.findAll({
        attributes: ["status", [fn("COUNT", col("id")), "count"]],
        group: ["status"],
      }),
      ImportRecord.findAll({
        where: criteria.where,
        attributes: [
          ...buildAggregationAttributes([
            [
              fn("COUNT", fn("DISTINCT", col("port_id"))),
              FIELD_NAMES.ACTIVE_PORTS,
            ],
            [
              fn("COUNT", fn("DISTINCT", col("category_id"))),
              FIELD_NAMES.ACTIVE_CATEGORIES,
            ],
          ]),
        ],
        include: [
          buildCategoryInclude({
            includeSuspended,
            attributes: [],
            yearMonth: criteria.monthRange.isSingleMonth
              ? criteria.monthRange.yearMonth
              : null,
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
    const parsed = parseRawAggregation(stats);

    res.json(
      successResponse({
        period: {
          yearMonth,
          startMonth,
          endMonth,
        },
        ports: {
          total: portCount,
          activeInPeriod: parseInt(stats[FIELD_NAMES.ACTIVE_PORTS]) || 0,
        },
        categories: {
          total: Object.values(statusBreakdown).reduce((a, b) => a + b, 0),
          byStatus: statusBreakdown,
          activeInPeriod:
            parseInt(stats[FIELD_NAMES.ACTIVE_CATEGORIES]) || 0,
        },
        imports: {
          totalQuantity: parsed.totalQuantity,
          totalValue: parsed.totalValue,
          totalBatches: parsed.totalBatches,
        },
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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

    const criteria = await buildQueryCriteria({
      portId,
      yearMonth,
      startMonth,
      endMonth,
      sourceCountry,
      includeSuspended,
    });

    const categoryInclude = buildCategoryInclude({
      includeSuspended,
      sourceCountry,
      yearMonth: criteria.monthRange.isSingleMonth
        ? criteria.monthRange.yearMonth
        : null,
      attributes: ["id", "name", "sourceCountry", "status"],
    });

    const records = await ImportRecord.findAll({
      where: criteria.where,
      attributes: [
        "portId",
        ...buildAggregationAttributes([
          [
            fn("COUNT", fn("DISTINCT", col("category_id"))),
            FIELD_NAMES.CATEGORY_COUNT,
          ],
        ]),
      ],
      include: [
        categoryInclude,
        buildPortInclude(["id", "name", "type", "location"]),
      ],
      group: ["port_id"],
      order: [[fn("SUM", col("value")), "DESC"]],
      subQuery: false,
      raw: true,
      nest: true,
    });

    const result = records.map((r) => {
      const parsed = parseRawAggregation(r);
      return {
        port: r.port,
        categoryCount: parseInt(r[FIELD_NAMES.CATEGORY_COUNT]) || 0,
        totalQuantity: parsed.totalQuantity,
        totalValue: parsed.totalValue,
        totalBatches: parsed.totalBatches,
      };
    });

    res.json(
      successResponse({
        period: { yearMonth, startMonth, endMonth, sourceCountry },
        list: result,
        total: result.length,
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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

    const criteria = await buildQueryCriteria({
      portId,
      yearMonth,
      startMonth,
      endMonth,
      sourceCountry,
      includeSuspended,
    });

    const categoryAttrs = ["id", "name", "sourceCountry", "firstApprovalDate"];
    const extraWhere = {};
    if (categoryId) extraWhere.id = categoryId;
    if (name) extraWhere.name = { [Op.like]: `%${name}%` };

    const categoryInclude = buildCategoryInclude({
      includeSuspended,
      sourceCountry,
      yearMonth: criteria.monthRange.isSingleMonth
        ? criteria.monthRange.yearMonth
        : null,
      attributes: categoryAttrs,
      extraWhere: Object.keys(extraWhere).length > 0 ? extraWhere : null,
      required: categoryId || name ? true : null,
    });

    const records = await ImportRecord.findAll({
      where: criteria.where,
      attributes: [
        "categoryId",
        ...buildAggregationAttributes([
          [
            fn("COUNT", fn("DISTINCT", col("port_id"))),
            FIELD_NAMES.PORT_COUNT,
          ],
        ]),
      ],
      include: [categoryInclude],
      group: ["category_id"],
      order: [[fn("SUM", col("value")), "DESC"]],
      subQuery: false,
      raw: true,
      nest: true,
    });

    const result = records.map((r) => {
      const parsed = parseRawAggregation(r);
      return {
        category: r.category,
        portCount: parseInt(r[FIELD_NAMES.PORT_COUNT]) || 0,
        totalQuantity: parsed.totalQuantity,
        totalValue: parsed.totalValue,
        totalBatches: parsed.totalBatches,
      };
    });

    res.json(
      successResponse({
        period: { yearMonth, startMonth, endMonth, portId },
        list: result,
        total: result.length,
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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

    const criteria = await buildQueryCriteria({
      portId,
      yearMonth,
      startMonth,
      endMonth,
      includeSuspended,
    });

    const records = await ImportRecord.findAll({
      where: criteria.where,
      attributes: [
        ...buildAggregationAttributes([
          [
            fn("COUNT", fn("DISTINCT", col("category_id"))),
            FIELD_NAMES.CATEGORY_COUNT,
          ],
          [
            fn("COUNT", fn("DISTINCT", col("port_id"))),
            FIELD_NAMES.PORT_COUNT,
          ],
        ]),
      ],
      include: [
        buildCategoryInclude({
          includeSuspended,
          yearMonth: criteria.monthRange.isSingleMonth
            ? criteria.monthRange.yearMonth
            : null,
          attributes: ["sourceCountry"],
        }),
      ],
      group: ["category.source_country"],
      order: [[fn("SUM", col("value")), "DESC"]],
      subQuery: false,
      raw: true,
      nest: true,
    });

    const result = records.map((r) => {
      const parsed = parseRawAggregation(r);
      return {
        sourceCountry: r.category.sourceCountry,
        categoryCount: parseInt(r[FIELD_NAMES.CATEGORY_COUNT]) || 0,
        portCount: parseInt(r[FIELD_NAMES.PORT_COUNT]) || 0,
        totalQuantity: parsed.totalQuantity,
        totalValue: parsed.totalValue,
        totalBatches: parsed.totalBatches,
      };
    });

    res.json(
      successResponse({
        period: { yearMonth, startMonth, endMonth, portId },
        list: result,
        total: result.length,
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
  }
});

router.get("/port/:id/approved-categories", async (req, res) => {
  try {
    const portId = parseInt(req.params.id);
    const port = await Port.findByPk(portId);
    if (!port) {
      throw createError(ERROR_MESSAGES.PORT_NOT_FOUND, 404);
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

    res.json(
      successResponse({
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
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
  }
});

router.get("/category/:id/yoy", async (req, res) => {
  try {
    const categoryId = parseInt(req.params.id);
    const { yearMonth, portId, includeSuspended = "false" } = req.query;

    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      throw createError(ERROR_MESSAGES.MISSING_YEAR_MONTH);
    }

    const category = await FruitCategory.findByPk(categoryId);
    if (!category) {
      throw createError(ERROR_MESSAGES.CATEGORY_NOT_FOUND, 404);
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
        yearMonth: buildMonthBetween(start, end),
      };
      if (portId) w.portId = portId;
      return w;
    };

    const fetchSum = async (where) => {
      const result = await ImportRecord.findAll({
        where,
        attributes: [
          [fn("SUM", col("quantity")), FIELD_NAMES.QUANTITY],
          [fn("SUM", col("value")), FIELD_NAMES.VALUE],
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
        quantity: parseFloat(result[0]?.[FIELD_NAMES.QUANTITY]) || 0,
        value: parseFloat(result[0]?.[FIELD_NAMES.VALUE]) || 0,
      };
    };

    const fetchMonthly = async (start, end) => {
      const w = {
        categoryId,
        yearMonth: buildMonthBetween(start, end),
      };
      if (portId) w.portId = portId;

      const records = await ImportRecord.findAll({
        where: w,
        attributes: [
          "yearMonth",
          [fn("SUM", col("quantity")), FIELD_NAMES.QUANTITY],
          [fn("SUM", col("value")), FIELD_NAMES.VALUE],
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
        quantity: parseFloat(r[FIELD_NAMES.QUANTITY]) || 0,
        value: parseFloat(r[FIELD_NAMES.VALUE]) || 0,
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

    res.json(
      successResponse({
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
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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
      throw createError(ERROR_MESSAGES.MISSING_MONTH_RANGE);
    }

    const monthRange = normalizeMonthRange({ startMonth, endMonth });

    const recordWhere = {
      yearMonth: monthRange.where.yearMonth,
    };
    if (portId) recordWhere.portId = portId;
    if (categoryId) recordWhere.categoryId = categoryId;

    const categoryInclude = buildCategoryInclude({
      includeSuspended,
      sourceCountry,
      attributes: ["sourceCountry"],
    });

    const baseAttrs = buildAggregationAttributes();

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
      result = records.map((r) => {
        const parsed = parseRawAggregation(r);
        return {
          period: r.yearMonth,
          totalQuantity: parsed.totalQuantity,
          totalValue: parsed.totalValue,
          totalBatches: parsed.totalBatches,
        };
      });
    } else if (dimension === "year") {
      result = records.map((r) => {
        const parsed = parseRawAggregation(r);
        return {
          period: r.year,
          totalQuantity: parsed.totalQuantity,
          totalValue: parsed.totalValue,
          totalBatches: parsed.totalBatches,
        };
      });
    } else {
      result = records.map((r) => {
        const parsed = parseRawAggregation(r);
        return {
          period: `${r.year}Q${r.quarter}`,
          totalQuantity: parsed.totalQuantity,
          totalValue: parsed.totalValue,
          totalBatches: parsed.totalBatches,
        };
      });
    }

    res.json(
      successResponse({
        dimension,
        filters: { portId, categoryId, sourceCountry },
        period: { startMonth, endMonth },
        list: result,
        total: result.length,
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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
      throw createError(ERROR_MESSAGES.PORT_NOT_FOUND, 404);
    }

    const criteria = await buildQueryCriteria({
      portId,
      yearMonth,
      startMonth,
      endMonth,
      includeSuspended,
    });

    const records = await ImportRecord.findAll({
      where: criteria.where,
      attributes: ["categoryId", ...buildAggregationAttributes()],
      include: [
        buildCategoryInclude({
          includeSuspended,
          yearMonth: criteria.monthRange.isSingleMonth
            ? criteria.monthRange.yearMonth
            : null,
          attributes: ["id", "name", "sourceCountry"],
        }),
      ],
      group: ["category_id"],
      order: [
        [
          fn("SUM", col(sortBy === "value" ? "value" : "quantity")),
          "DESC",
        ],
      ],
      subQuery: false,
      limit: parseInt(topN),
      raw: true,
      nest: true,
    });

    let rank = 1;
    const result = records.map((r) => {
      const parsed = parseRawAggregation(r);
      return {
        rank: rank++,
        category: r.category,
        totalQuantity: parsed.totalQuantity,
        totalValue: parsed.totalValue,
        totalBatches: parsed.totalBatches,
      };
    });

    res.json(
      successResponse({
        port: port.toJSON(),
        period: { yearMonth, startMonth, endMonth },
        sortBy,
        topN: parseInt(topN),
        ranking: result,
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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
      throw createError(ERROR_MESSAGES.POLICY_NOT_FOUND, 404);
    }

    const effectiveDate = policy.effectiveDate;
    const effectiveYM = effectiveDate.substring(0, 7);
    const effectiveYear = parseInt(effectiveYM.substring(0, 4));
    const effectiveMonth = parseInt(effectiveYM.substring(5, 7));

    const beforeStartYM = `${effectiveYear - 1}-${String(effectiveMonth).padStart(2, "0")}`;
    const beforeEndYM =
      effectiveMonth > 1
        ? `${effectiveYear}-${String(effectiveMonth - 1).padStart(2, "0")}`
        : `${effectiveYear - 1}-12`;

    const portIds = policy.ports.map((p) => p.id);
    const categoryIds = policy.categories.map((c) => c.id);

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
        yearMonth: buildMonthBetween(startYM, endYM),
      };
      if (portIds.length > 0) where.portId = { [Op.in]: portIds };
      if (categoryIds.length > 0)
        where.categoryId = { [Op.in]: categoryIds };

      const result = await ImportRecord.findAll({
        where,
        attributes: [
          ...buildAggregationAttributes([
            [
              fn("COUNT", fn("DISTINCT", col("port_id"))),
              FIELD_NAMES.ACTIVE_PORTS,
            ],
            [
              fn("COUNT", fn("DISTINCT", col("category_id"))),
              FIELD_NAMES.ACTIVE_CATEGORIES,
            ],
          ]),
        ],
        include: [
          buildCategoryInclude({
            includeSuspended,
            attributes: [],
          }),
        ],
        raw: true,
      });
      const stats = result[0] || {};
      const parsed = parseRawAggregation(stats);
      return {
        totalQuantity: parsed.totalQuantity,
        totalValue: parsed.totalValue,
        totalBatches: parsed.totalBatches,
        activePorts: parseInt(stats[FIELD_NAMES.ACTIVE_PORTS]) || 0,
        activeCategories: parseInt(stats[FIELD_NAMES.ACTIVE_CATEGORIES]) || 0,
      };
    };

    const fetchMonthlyTrend = async (startYM, endYM) => {
      const where = {
        yearMonth: buildMonthBetween(startYM, endYM),
      };
      if (portIds.length > 0) where.portId = { [Op.in]: portIds };
      if (categoryIds.length > 0)
        where.categoryId = { [Op.in]: categoryIds };

      const records = await ImportRecord.findAll({
        where,
        attributes: ["yearMonth", ...buildAggregationAttributes()],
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
      return records.map((r) => {
        const parsed = parseRawAggregation(r);
        return {
          yearMonth: r.yearMonth,
          totalQuantity: parsed.totalQuantity,
          totalValue: parsed.totalValue,
        };
      });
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

    res.json(
      successResponse({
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
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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

    res.json(
      successResponse({
        totalPolicies: policies.length,
        byStatus: {
          active: activePolicies.length,
          expired: expiredPolicies.length,
          revoked: revokedPolicies.length,
        },
        totalSuspendedCategories: allSuspendedCategoryIds.size,
        suspendedByPolicy,
        policies: summary,
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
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
      throw createError(ERROR_MESSAGES.POLICY_NOT_FOUND, 404);
    }

    const checkYM =
      yearMonth || new Date().toISOString().substring(0, 7);
    const currentYear = parseInt(checkYM.substring(0, 4));
    const currentMonth = checkYM.substring(5, 7);

    const portIds = policy.ports.map((p) => p.id);
    const categoryIds = policy.categories.map((c) => c.id);

    const buildBaseWhere = () => {
      const w = {};
      if (portIds.length > 0) w.portId = { [Op.in]: portIds };
      if (categoryIds.length > 0)
        w.categoryId = { [Op.in]: categoryIds };
      return w;
    };

    const currentYTDStart = `${currentYear}-01`;
    const currentYTDEnd = checkYM;
    const lastYearYTDStart = `${currentYear - 1}-01`;
    const lastYearYTDEnd = `${currentYear - 1}-${currentMonth}`;

    const fetchSum = async (startYM, endYM) => {
      const where = {
        ...buildBaseWhere(),
        yearMonth: buildMonthBetween(startYM, endYM),
      };
      const result = await ImportRecord.findAll({
        where,
        attributes: [
          [fn("SUM", col("quantity")), FIELD_NAMES.QUANTITY],
          [fn("SUM", col("value")), FIELD_NAMES.VALUE],
          [fn("SUM", col("batch_count")), FIELD_NAMES.BATCHES],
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
        quantity: parseFloat(result[0]?.[FIELD_NAMES.QUANTITY]) || 0,
        value: parseFloat(result[0]?.[FIELD_NAMES.VALUE]) || 0,
        batches: parseInt(result[0]?.[FIELD_NAMES.BATCHES]) || 0,
      };
    };

    const fetchMonthly = async (startYM, endYM) => {
      const where = {
        ...buildBaseWhere(),
        yearMonth: buildMonthBetween(startYM, endYM),
      };
      const records = await ImportRecord.findAll({
        where,
        attributes: [
          "yearMonth",
          [fn("SUM", col("quantity")), FIELD_NAMES.QUANTITY],
          [fn("SUM", col("value")), FIELD_NAMES.VALUE],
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
        quantity: parseFloat(r[FIELD_NAMES.QUANTITY]) || 0,
        value: parseFloat(r[FIELD_NAMES.VALUE]) || 0,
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

    res.json(
      successResponse({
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
          valueYoY: calcYoY(
            currentMonthData.value,
            lastYearMonthData.value,
          ),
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
      }),
    );
  } catch (error) {
    handleRouteError(res, error);
  }
});

module.exports = router;
