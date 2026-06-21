const express = require("express");
const router = express.Router();
const FruitCategory = require("../models/FruitCategory");
const Port = require("../models/Port");
const sequelize = require("../config/database");
const { Op } = require("sequelize");
const {
  addStatusHistory,
  getStatusHistory,
  getImportRecordsForStatusPeriod,
  getStatusAtYearMonth,
} = require("../utils/categoryStatus");
const ImportRecord = require("../models/ImportRecord");

router.get("/", async (req, res) => {
  try {
    const {
      name,
      sourceCountry,
      status,
      portId,
      page = 1,
      pageSize = 20,
    } = req.query;
    const where = {};

    if (name) where.name = { [Op.like]: `%${name}%` };
    if (sourceCountry) where.sourceCountry = sourceCountry;
    if (status) where.status = status;

    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const limit = parseInt(pageSize);

    const { count, rows } = await FruitCategory.findAndCountAll({
      where,
      offset,
      limit,
      order: [["id", "ASC"]],
    });

    let categories = rows.map((c) => c.toJSON());

    if (portId) {
      const pid = parseInt(portId);
      categories = categories.filter(
        (cat) =>
          Array.isArray(cat.applicablePortIds) &&
          cat.applicablePortIds.includes(pid),
      );
    }

    res.json({
      code: 0,
      message: "success",
      data: {
        list: categories,
        total: count,
        page: parseInt(page),
        pageSize: parseInt(pageSize),
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/countries", async (req, res) => {
  try {
    const countries = await FruitCategory.findAll({
      attributes: [
        "sourceCountry",
        [sequelize.fn("COUNT", sequelize.col("id")), "categoryCount"],
      ],
      group: ["sourceCountry"],
      order: [[sequelize.fn("COUNT", sequelize.col("id")), "DESC"]],
    });
    res.json({
      code: 0,
      message: "success",
      data: countries.map((c) => ({
        country: c.sourceCountry,
        categoryCount: parseInt(c.dataValues.categoryCount),
      })),
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const catJson = category.toJSON();
    const ports = await Port.findAll({
      where: {
        id: { [Op.in]: catJson.applicablePortIds || [] },
      },
    });

    res.json({
      code: 0,
      message: "success",
      data: {
        ...catJson,
        applicablePorts: ports.map((p) => ({
          id: p.id,
          name: p.name,
          type: p.type,
        })),
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/:id/ports", async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const portIds = category.applicablePortIds || [];
    const ports = await Port.findAll({
      where: { id: { [Op.in]: portIds } },
      order: [["id", "ASC"]],
    });

    res.json({
      code: 0,
      message: "success",
      data: {
        category: {
          id: category.id,
          name: category.name,
          sourceCountry: category.sourceCountry,
        },
        ports: ports.map((p) => p.toJSON()),
        total: ports.length,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      name,
      scientificName,
      sourceCountry,
      customsPolicy,
      firstApprovalDate,
      applicablePortIds,
      status,
      suspensionReason,
      suspensionDate,
      description,
    } = req.body;

    if (!name || !sourceCountry || !applicablePortIds) {
      return res
        .status(400)
        .json({ code: 1, message: "名称、来源国、适用口岸为必填项" });
    }

    const validStatuses = ["拟备案", "已准入", "暂停"];
    const finalStatus = status || "拟备案";
    if (!validStatuses.includes(finalStatus)) {
      return res.status(400).json({ code: 1, message: "状态值不合法" });
    }

    if (finalStatus === "已准入" && !firstApprovalDate) {
      return res
        .status(400)
        .json({ code: 1, message: "已准入品类必须填写首次准入日期" });
    }

    const category = await FruitCategory.create({
      name,
      scientificName,
      sourceCountry,
      customsPolicy,
      firstApprovalDate,
      applicablePortIds: Array.isArray(applicablePortIds)
        ? JSON.stringify(applicablePortIds)
        : JSON.stringify(applicablePortIds || []),
      status: finalStatus,
      suspensionReason: finalStatus === "暂停" ? suspensionReason : null,
      suspensionDate: finalStatus === "暂停" ? suspensionDate : null,
      description,
    });

    res.json({ code: 0, message: "创建成功", data: category.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const {
      name,
      scientificName,
      sourceCountry,
      customsPolicy,
      firstApprovalDate,
      applicablePortIds,
      status,
      suspensionReason,
      suspensionDate,
      description,
      statusReason,
      sourcePolicyId,
    } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (scientificName !== undefined)
      updateData.scientificName = scientificName;
    if (sourceCountry !== undefined) updateData.sourceCountry = sourceCountry;
    if (customsPolicy !== undefined) updateData.customsPolicy = customsPolicy;
    if (firstApprovalDate !== undefined)
      updateData.firstApprovalDate = firstApprovalDate;
    if (applicablePortIds !== undefined) {
      updateData.applicablePortIds = Array.isArray(applicablePortIds)
        ? JSON.stringify(applicablePortIds)
        : JSON.stringify(applicablePortIds || []);
    }

    let statusChanged = false;
    let newStatus = category.status;
    let effectiveDate = null;

    if (status !== undefined) {
      const validStatuses = ["拟备案", "已准入", "暂停"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ code: 1, message: "状态值不合法" });
      }

      if (status !== category.status) {
        statusChanged = true;
        newStatus = status;
        updateData.status = status;

        if (status === "暂停") {
          updateData.suspensionReason =
            suspensionReason || category.suspensionReason;
          updateData.suspensionDate =
            suspensionDate || new Date().toISOString().split("T")[0];
          effectiveDate = updateData.suspensionDate;
        } else if (status !== "暂停") {
          updateData.suspensionReason = null;
          updateData.suspensionDate = null;
          effectiveDate = new Date().toISOString().split("T")[0];
        }
      }
    }

    if (description !== undefined) updateData.description = description;

    await category.update(updateData);

    if (statusChanged) {
      await addStatusHistory(category.id, newStatus, effectiveDate, {
        reason:
          statusReason ||
          suspensionReason ||
          (newStatus === "已准入" ? "状态更新" : null),
        sourcePolicyId,
      });
    }

    res.json({ code: 0, message: "更新成功", data: category.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.patch("/:id/status", async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const {
      status,
      suspensionReason,
      suspensionDate,
      statusReason,
      sourcePolicyId,
    } = req.body;
    const validStatuses = ["拟备案", "已准入", "暂停"];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ code: 1, message: "状态值不合法" });
    }

    if (status === "暂停" && !suspensionReason) {
      return res
        .status(400)
        .json({ code: 1, message: "暂停状态必须填写暂停原因" });
    }

    const updateData = { status };
    let effectiveDate = null;
    if (status === "暂停") {
      updateData.suspensionReason = suspensionReason;
      updateData.suspensionDate =
        suspensionDate || new Date().toISOString().split("T")[0];
      effectiveDate = updateData.suspensionDate;
    } else {
      updateData.suspensionReason = null;
      updateData.suspensionDate = null;
      effectiveDate = new Date().toISOString().split("T")[0];
    }

    await category.update(updateData);

    if (status !== category.status) {
      await addStatusHistory(category.id, status, effectiveDate, {
        reason:
          statusReason ||
          suspensionReason ||
          (status === "已准入" ? "恢复准入" : null),
        sourcePolicyId,
      });
    }

    res.json({
      code: 0,
      message: `状态已更新为${status}`,
      data: category.toJSON(),
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/:id/status-history", async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const history = await getStatusHistory(category.id);

    const historyWithRecords = [];
    for (const h of history) {
      const records = await getImportRecordsForStatusPeriod(category.id, h.id);
      const totalQuantity = records.reduce(
        (sum, r) => sum + parseFloat(r.quantity || 0),
        0,
      );
      const totalValue = records.reduce(
        (sum, r) => sum + parseFloat(r.value || 0),
        0,
      );

      historyWithRecords.push({
        ...h,
        affectedRecords: {
          count: records.length,
          totalQuantity: parseFloat(totalQuantity.toFixed(2)),
          totalValue: parseFloat(totalValue.toFixed(2)),
        },
        sampleRecords: records.slice(0, 10),
      });
    }

    res.json({
      code: 0,
      message: "success",
      data: {
        category: {
          id: category.id,
          name: category.name,
          sourceCountry: category.sourceCountry,
          currentStatus: category.status,
        },
        statusHistory: historyWithRecords,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/:id/status-history/:historyId/records", async (req, res) => {
  try {
    const categoryId = parseInt(req.params.id);
    const historyId = parseInt(req.params.historyId);
    const { portId, startMonth, endMonth, page = 1, pageSize = 20 } = req.query;

    const category = await FruitCategory.findByPk(categoryId);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const CategoryStatusHistory = require("../models/CategoryStatusHistory");
    const history = await CategoryStatusHistory.findByPk(historyId);
    if (!history || history.categoryId !== categoryId) {
      return res.status(404).json({ code: 1, message: "状态历史记录不存在" });
    }

    const startYM = history.effectiveDate.substring(0, 7);
    const endYM = history.endDate ? history.endDate.substring(0, 7) : "9999-12";

    const where = {
      categoryId,
      yearMonth: { [Op.between]: [startYM, endYM] },
    };

    if (portId) where.portId = portId;
    if (startMonth) where.yearMonth[Op.gte] = startMonth;
    if (endMonth) where.yearMonth[Op.lte] = endMonth;

    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const limit = parseInt(pageSize);

    const { count, rows } = await ImportRecord.findAndCountAll({
      where,
      include: [
        {
          model: Port,
          as: "port",
          attributes: ["id", "name", "type"],
        },
      ],
      offset,
      limit,
      order: [["yearMonth", "DESC"]],
    });

    const totals = await ImportRecord.findOne({
      where,
      attributes: [
        [sequelize.fn("SUM", sequelize.col("quantity")), "totalQuantity"],
        [sequelize.fn("SUM", sequelize.col("value")), "totalValue"],
        [sequelize.fn("SUM", sequelize.col("batch_count")), "totalBatches"],
      ],
      raw: true,
    });

    res.json({
      code: 0,
      message: "success",
      data: {
        category: {
          id: category.id,
          name: category.name,
          sourceCountry: category.sourceCountry,
        },
        statusPeriod: {
          id: history.id,
          status: history.status,
          effectiveDate: history.effectiveDate,
          endDate: history.endDate,
          reason: history.reason,
        },
        summary: {
          totalRecords: count,
          totalQuantity: parseFloat(totals?.totalQuantity || 0),
          totalValue: parseFloat(totals?.totalValue || 0),
          totalBatches: parseInt(totals?.totalBatches || 0),
        },
        records: rows.map((r) => r.toJSON()),
        page: parseInt(page),
        pageSize: parseInt(pageSize),
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/:id/status-at/:yearMonth", async (req, res) => {
  try {
    const categoryId = parseInt(req.params.id);
    const yearMonth = req.params.yearMonth;

    if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res.status(400).json({ code: 1, message: "年月格式应为YYYY-MM" });
    }

    const category = await FruitCategory.findByPk(categoryId);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    const status = await getStatusAtYearMonth(categoryId, yearMonth);

    res.json({
      code: 0,
      message: "success",
      data: {
        category: {
          id: category.id,
          name: category.name,
          sourceCountry: category.sourceCountry,
        },
        yearMonth,
        status,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: "品类不存在" });
    }

    await category.destroy();
    res.json({ code: 0, message: "删除成功" });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

module.exports = router;
