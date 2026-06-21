const { Op } = require("sequelize");
const moment = require("moment");
const CategoryStatusHistory = require("../models/CategoryStatusHistory");
const FruitCategory = require("../models/FruitCategory");

async function getStatusAtDate(categoryId, targetDate) {
  const targetDateStr = typeof targetDate === "string" ? targetDate : targetDate.toISOString().split("T")[0];

  const history = await CategoryStatusHistory.findOne({
    where: {
      categoryId,
      effectiveDate: { [Op.lte]: targetDateStr },
      [Op.or]: [
        { endDate: null },
        { endDate: { [Op.gt]: targetDateStr } },
      ],
    },
    order: [["effectiveDate", "DESC"]],
  });

  if (history) {
    return {
      status: history.status,
      effectiveDate: history.effectiveDate,
      endDate: history.endDate,
      reason: history.reason,
      sourcePolicyId: history.sourcePolicyId,
      fromHistory: true,
    };
  }

  const category = await FruitCategory.findByPk(categoryId);
  if (!category) return null;

  return {
    status: category.status,
    effectiveDate: category.suspensionDate || category.firstApprovalDate || null,
    endDate: null,
    reason: category.suspensionReason || null,
    sourcePolicyId: null,
    fromHistory: false,
  };
}

async function getStatusAtYearMonth(categoryId, yearMonth) {
  const monthStart = `${yearMonth}-01`;
  const monthEnd = moment(yearMonth, "YYYY-MM").endOf("month").format("YYYY-MM-DD");

  const overlappingSuspended = await CategoryStatusHistory.findOne({
    where: {
      categoryId,
      status: "暂停",
      effectiveDate: { [Op.lte]: monthEnd },
      [Op.or]: [
        { endDate: null },
        { endDate: { [Op.gte]: monthStart } },
      ],
    },
    order: [["effectiveDate", "DESC"]],
  });

  if (overlappingSuspended) {
    return {
      status: overlappingSuspended.status,
      effectiveDate: overlappingSuspended.effectiveDate,
      endDate: overlappingSuspended.endDate,
      reason: overlappingSuspended.reason,
      sourcePolicyId: overlappingSuspended.sourcePolicyId,
      fromHistory: true,
    };
  }

  const activeHistory = await CategoryStatusHistory.findOne({
    where: {
      categoryId,
      effectiveDate: { [Op.lte]: monthEnd },
      [Op.or]: [
        { endDate: null },
        { endDate: { [Op.gte]: monthStart } },
      ],
    },
    order: [["effectiveDate", "DESC"]],
  });

  if (activeHistory) {
    return {
      status: activeHistory.status,
      effectiveDate: activeHistory.effectiveDate,
      endDate: activeHistory.endDate,
      reason: activeHistory.reason,
      sourcePolicyId: activeHistory.sourcePolicyId,
      fromHistory: true,
    };
  }

  return await getStatusAtDate(categoryId, monthStart);
}

async function getStatusHistory(categoryId) {
  const histories = await CategoryStatusHistory.findAll({
    where: { categoryId },
    order: [["effectiveDate", "ASC"]],
    include: [
      {
        model: require("../models/Policy"),
        as: "sourcePolicy",
        attributes: ["id", "name", "type", "documentNumber"],
      },
    ],
  });

  return histories.map((h) => h.toJSON());
}

async function addStatusHistory(
  categoryId,
  status,
  effectiveDate,
  options = {}
) {
  const { reason, remarks, sourcePolicyId, endDate = null } = options;

  const lastHistory = await CategoryStatusHistory.findOne({
    where: { categoryId },
    order: [["effectiveDate", "DESC"]],
  });

  if (lastHistory && !lastHistory.endDate) {
    const dayBefore = moment(effectiveDate).subtract(1, "days").format("YYYY-MM-DD");
    await lastHistory.update({ endDate: dayBefore });
  }

  const newHistory = await CategoryStatusHistory.create({
    categoryId,
    status,
    effectiveDate,
    endDate,
    reason,
    remarks,
    sourcePolicyId,
  });

  return newHistory;
}

async function getImportRecordsForStatusPeriod(
  categoryId,
  statusHistoryId,
  options = {}
) {
  const history = await CategoryStatusHistory.findByPk(statusHistoryId);
  if (!history || history.categoryId !== categoryId) {
    return [];
  }

  const ImportRecord = require("../models/ImportRecord");
  const Port = require("../models/Port");

  const startYM = history.effectiveDate.substring(0, 7);
  const endYM = history.endDate ? history.endDate.substring(0, 7) : "9999-12";

  const where = {
    categoryId,
    yearMonth: { [Op.between]: [startYM, endYM] },
  };

  if (options.portId) where.portId = options.portId;
  if (options.startMonth) where.yearMonth[Op.gte] = options.startMonth;
  if (options.endMonth) where.yearMonth[Op.lte] = options.endMonth;

  const records = await ImportRecord.findAll({
    where,
    include: [
      {
        model: Port,
        as: "port",
        attributes: ["id", "name", "type"],
      },
    ],
    order: [["yearMonth", "DESC"]],
  });

  return records.map((r) => r.toJSON());
}

function buildStatusFilterForYearMonth(yearMonth, includeSuspended = false) {
  const targetDate = `${yearMonth}-01`;
  const endOfMonth = `${yearMonth}-31`;

  if (includeSuspended === true || includeSuspended === "true") {
    return null;
  }

  return {
    id: {
      [Op.notIn]: require("sequelize").literal(`(
        SELECT DISTINCT category_id
        FROM category_status_histories
        WHERE status = '暂停'
          AND effective_date <= '${endOfMonth}'
          AND (end_date IS NULL OR end_date >= '${targetDate}')
      )`),
    },
  };
}

module.exports = {
  getStatusAtDate,
  getStatusAtYearMonth,
  getStatusHistory,
  addStatusHistory,
  getImportRecordsForStatusPeriod,
  buildStatusFilterForYearMonth,
};
