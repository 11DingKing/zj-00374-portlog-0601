const { Op } = require("sequelize");
const moment = require("moment");
const sequelize = require("../config/database");
const FruitCategory = require("../models/FruitCategory");

function buildCategoryValidityFilter(includeSuspended = false) {
  if (includeSuspended === true || includeSuspended === "true") {
    return null;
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

function buildCategoryValidityFilterForYearMonth(
  yearMonth,
  includeSuspended = false,
) {
  if (includeSuspended === true || includeSuspended === "true") {
    return null;
  }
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

function buildCategoryInclude(extra = {}) {
  const {
    includeSuspended = false,
    sourceCountry,
    yearMonth,
    attributes = ["id", "name", "sourceCountry", "status", "suspensionDate"],
  } = extra;

  const validityFilter = yearMonth
    ? buildCategoryValidityFilterForYearMonth(yearMonth, includeSuspended)
    : buildCategoryValidityFilter(includeSuspended);
  const hasValidityFilter = validityFilter !== null;

  const whereParts = [];
  if (hasValidityFilter) {
    whereParts.push(validityFilter);
  }
  if (sourceCountry) {
    whereParts.push({ sourceCountry });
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

  return {
    model: FruitCategory,
    as: "category",
    attributes,
    ...(hasWhere ? { where: combinedWhere } : {}),
    required: hasWhere,
  };
}

module.exports = {
  buildCategoryValidityFilter,
  buildCategoryValidityFilterForYearMonth,
  buildCategoryInclude,
};
