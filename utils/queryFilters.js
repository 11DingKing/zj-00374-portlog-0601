const { Op } = require("sequelize");
const sequelize = require("../config/database");
const FruitCategory = require("../models/FruitCategory");

function buildCategoryValidityFilter(includeSuspended = false) {
  if (includeSuspended === true || includeSuspended === "true") {
    return null;
  }
  return sequelize.literal(`
    (
      "category"."status" != '暂停'
      OR ("category"."status" = '暂停' AND "category"."suspension_date" IS NULL)
      OR ("category"."status" = '暂停' AND strftime('%Y-%m', "category"."suspension_date") > "ImportRecord"."year_month")
    )
  `);
}

function buildCategoryInclude(extra = {}) {
  const {
    includeSuspended = false,
    sourceCountry,
    attributes = ["id", "name", "sourceCountry", "status", "suspensionDate"],
  } = extra;

  const validityFilter = buildCategoryValidityFilter(includeSuspended);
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
  buildCategoryInclude,
};
