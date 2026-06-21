const {
  buildCategoryStatusFilter,
  buildCategoryInclude,
} = require("./recordQuery");

function buildCategoryValidityFilter(includeSuspended = false) {
  return buildCategoryStatusFilter({ includeSuspended, yearMonth: null });
}

function buildCategoryValidityFilterForYearMonth(
  yearMonth,
  includeSuspended = false,
) {
  return buildCategoryStatusFilter({ includeSuspended, yearMonth });
}

module.exports = {
  buildCategoryValidityFilter,
  buildCategoryValidityFilterForYearMonth,
  buildCategoryInclude,
};
