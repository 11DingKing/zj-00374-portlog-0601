const { Op, col, fn } = require("sequelize");
const moment = require("moment");
const sequelize = require("../config/database");
const ImportRecord = require("../models/ImportRecord");
const ImportRecordPolicy = require("../models/ImportRecordPolicy");
const Port = require("../models/Port");
const FruitCategory = require("../models/FruitCategory");
const Policy = require("../models/Policy");
const { getStatusAtYearMonth } = require("./categoryStatus");

const ERROR_MESSAGES = {
  INVALID_YEAR_MONTH: "年月格式应为YYYY-MM",
  MISSING_YEAR_MONTH: "请提供有效的yearMonth参数（YYYY-MM格式）",
  MISSING_MONTH_RANGE: "请提供startMonth和endMonth参数",
  RECORD_NOT_FOUND: "记录不存在",
  PORT_NOT_FOUND: "口岸不存在",
  CATEGORY_NOT_FOUND: "品类不存在",
  POLICY_NOT_FOUND: "政策不存在",
  REQUIRED_FIELDS: "口岸、品类、年月为必填项",
  INTERNAL_ERROR: "服务器内部错误",
};

const FIELD_NAMES = {
  TOTAL_QUANTITY: "totalQuantity",
  TOTAL_VALUE: "totalValue",
  TOTAL_BATCHES: "totalBatches",
  QUANTITY: "quantity",
  VALUE: "value",
  BATCHES: "batches",
  ACTIVE_PORTS: "activePorts",
  ACTIVE_CATEGORIES: "activeCategories",
  CATEGORY_COUNT: "categoryCount",
  PORT_COUNT: "portCount",
};

function normalizeMonthRange(params = {}) {
  const { yearMonth, startMonth, endMonth } = params;
  const result = {
    yearMonth: null,
    startMonth: null,
    endMonth: null,
    isSingleMonth: false,
    isRange: false,
    where: {},
  };

  if (yearMonth) {
    if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
      throw new Error(ERROR_MESSAGES.INVALID_YEAR_MONTH);
    }
    result.yearMonth = yearMonth;
    result.startMonth = yearMonth;
    result.endMonth = yearMonth;
    result.isSingleMonth = true;
    result.where.yearMonth = yearMonth;
  } else if (startMonth || endMonth) {
    const ymWhere = {};
    if (startMonth) {
      if (!/^\d{4}-\d{2}$/.test(startMonth)) {
        throw new Error(ERROR_MESSAGES.INVALID_YEAR_MONTH);
      }
      result.startMonth = startMonth;
      ymWhere[Op.gte] = startMonth;
    }
    if (endMonth) {
      if (!/^\d{4}-\d{2}$/.test(endMonth)) {
        throw new Error(ERROR_MESSAGES.INVALID_YEAR_MONTH);
      }
      result.endMonth = endMonth;
      ymWhere[Op.lte] = endMonth;
    }
    if (Object.keys(ymWhere).length > 0) {
      result.isRange = true;
      result.where.yearMonth = ymWhere;
    }
  }

  return result;
}

function buildMonthBetween(startMonth, endMonth) {
  return { [Op.between]: [startMonth, endMonth] };
}

function buildCategoryStatusFilter({
  includeSuspended = false,
  yearMonth = null,
} = {}) {
  if (includeSuspended === true || includeSuspended === "true") {
    return null;
  }

  if (yearMonth) {
    const targetDate = `${yearMonth}-01`;
    const endOfMonth = moment(yearMonth, "YYYY-MM")
      .endOf("month")
      .format("YYYY-MM-DD");

    return sequelize.literal(`
      (
        NOT EXISTS (
          SELECT 1
          FROM category_status_histories csh
          WHERE csh.category_id = "category"."id"
            AND csh.status = '暂停'
            AND csh.effective_date <= '${endOfMonth}'
            AND (csh.end_date IS NULL OR csh.end_date >= '${targetDate}')
        )
      )
    `);
  }

  return sequelize.literal(`
    (
      NOT EXISTS (
        SELECT 1
        FROM category_status_histories csh
        WHERE csh.category_id = "category"."id"
          AND csh.status = '暂停'
          AND csh.effective_date <= ("ImportRecord"."year_month" || '-31')
          AND (csh.end_date IS NULL OR csh.end_date >= ("ImportRecord"."year_month" || '-01'))
      )
    )
  `);
}

function buildCategoryInclude(options = {}) {
  const {
    includeSuspended = false,
    sourceCountry,
    yearMonth,
    attributes = ["id", "name", "sourceCountry", "status", "suspensionDate"],
    extraWhere = null,
    required = null,
  } = options;

  const validityFilter = buildCategoryStatusFilter({
    includeSuspended,
    yearMonth,
  });
  const hasValidityFilter = validityFilter !== null;

  const whereParts = [];
  if (hasValidityFilter) {
    whereParts.push(validityFilter);
  }
  if (sourceCountry) {
    whereParts.push({ sourceCountry });
  }
  if (extraWhere) {
    whereParts.push(extraWhere);
  }

  let combinedWhere;
  if (whereParts.length === 0) {
    combinedWhere = undefined;
  } else if (whereParts.length === 1) {
    combinedWhere = whereParts[0];
  } else {
    combinedWhere = sequelize.and(...whereParts);
  }

  const hasWhere = combinedWhere !== undefined;
  const isRequired = required !== null ? required : hasWhere;

  return {
    model: FruitCategory,
    as: "category",
    attributes,
    ...(hasWhere ? { where: combinedWhere } : {}),
    required: isRequired,
  };
}

function buildPortInclude(attributes = ["id", "name", "type", "location"]) {
  return {
    model: Port,
    as: "port",
    attributes,
  };
}

function buildPolicyInclude(
  attributes = ["id", "name", "type", "status", "effectiveDate", "expiryDate"],
) {
  return {
    model: Policy,
    as: "matchedPolicies",
    attributes,
    through: { attributes: ["matchedAt"] },
  };
}

async function buildPolicyFilter(policyId) {
  if (!policyId) return null;

  const hitRecordIds = await ImportRecordPolicy.findAll({
    where: { policyId },
    attributes: ["importRecordId"],
  });
  const ids = hitRecordIds.map((r) => r.importRecordId);
  return { id: { [Op.in]: ids.length > 0 ? ids : [-1] } };
}

function buildPagination({ page = 1, pageSize = 20 } = {}) {
  const pageNum = parseInt(page);
  const size = parseInt(pageSize);
  return {
    offset: (pageNum - 1) * size,
    limit: size,
    page: pageNum,
    pageSize: size,
  };
}

function buildBaseWhere(params = {}) {
  const { portId, categoryId, sourceCountry } = params;
  const where = {};
  if (portId) where.portId = portId;
  if (categoryId) where.categoryId = categoryId;
  return where;
}

async function buildQueryCriteria(params = {}) {
  const {
    portId,
    categoryId,
    yearMonth,
    startMonth,
    endMonth,
    sourceCountry,
    includeSuspended = "false",
    policyId,
  } = params;

  const monthRange = normalizeMonthRange({ yearMonth, startMonth, endMonth });
  const baseWhere = buildBaseWhere({ portId, categoryId });
  const policyFilter = await buildPolicyFilter(policyId);

  const where = {
    ...baseWhere,
    ...monthRange.where,
    ...(policyFilter || {}),
  };

  const categoryInclude = buildCategoryInclude({
    includeSuspended,
    sourceCountry,
    yearMonth: monthRange.isSingleMonth ? monthRange.yearMonth : null,
  });

  return {
    monthRange,
    where,
    categoryInclude,
    includeSuspended,
    sourceCountry,
  };
}

function buildAggregationAttributes(extraAttrs = []) {
  return [
    [fn("SUM", col("quantity")), FIELD_NAMES.TOTAL_QUANTITY],
    [fn("SUM", col("value")), FIELD_NAMES.TOTAL_VALUE],
    [fn("SUM", col("batch_count")), FIELD_NAMES.TOTAL_BATCHES],
    ...extraAttrs,
  ];
}

function parseAggregationResult(record) {
  if (!record) return null;
  const data = record.dataValues || record;
  return {
    [FIELD_NAMES.TOTAL_QUANTITY]: parseFloat(data[FIELD_NAMES.TOTAL_QUANTITY]) || 0,
    [FIELD_NAMES.TOTAL_VALUE]: parseFloat(data[FIELD_NAMES.TOTAL_VALUE]) || 0,
    [FIELD_NAMES.TOTAL_BATCHES]: parseInt(data[FIELD_NAMES.TOTAL_BATCHES]) || 0,
  };
}

function parseRawAggregation(rawRecord) {
  if (!rawRecord) return null;
  return {
    [FIELD_NAMES.TOTAL_QUANTITY]: parseFloat(rawRecord[FIELD_NAMES.TOTAL_QUANTITY]) || 0,
    [FIELD_NAMES.TOTAL_VALUE]: parseFloat(rawRecord[FIELD_NAMES.TOTAL_VALUE]) || 0,
    [FIELD_NAMES.TOTAL_BATCHES]: parseInt(rawRecord[FIELD_NAMES.TOTAL_BATCHES]) || 0,
  };
}

function successResponse(data, message = "success") {
  return {
    code: 0,
    message,
    data,
  };
}

function errorResponse(message, code = 1, status = 500) {
  return {
    code,
    message,
    status,
  };
}

function handleRouteError(res, error) {
  console.error("[Route Error]:", error.message);
  const status = error.status || 500;
  const code = error.code || 1;
  const message = error.message || ERROR_MESSAGES.INTERNAL_ERROR;
  res.status(status).json({ code, message });
}

function createError(message, status = 400, code = 1) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

async function enrichRecordWithMonthStatus(record) {
  const json = record.toJSON ? record.toJSON() : record;
  if (json.category && json.yearMonth) {
    const statusAtMonth = await getStatusAtYearMonth(
      json.categoryId,
      json.yearMonth,
    );
    json.category.statusAtMonth = statusAtMonth;
  }
  return json;
}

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

module.exports = {
  ERROR_MESSAGES,
  FIELD_NAMES,
  normalizeMonthRange,
  buildMonthBetween,
  buildCategoryStatusFilter,
  buildCategoryInclude,
  buildPortInclude,
  buildPolicyInclude,
  buildPolicyFilter,
  buildPagination,
  buildBaseWhere,
  buildQueryCriteria,
  buildAggregationAttributes,
  parseAggregationResult,
  parseRawAggregation,
  successResponse,
  errorResponse,
  handleRouteError,
  createError,
  enrichRecordWithMonthStatus,
  getYearFromYM,
  subtractYear,
  calcYoY,
};
