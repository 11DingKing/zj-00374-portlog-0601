const express = require("express");
const router = express.Router();
const ImportRecord = require("../models/ImportRecord");
const ImportRecordPolicy = require("../models/ImportRecordPolicy");
const Port = require("../models/Port");
const FruitCategory = require("../models/FruitCategory");
const Policy = require("../models/Policy");
const sequelize = require("../config/database");
const { Op } = require("sequelize");
const { buildCategoryInclude } = require("../utils/queryFilters");
const { getStatusAtYearMonth } = require("../utils/categoryStatus");

async function matchPoliciesForRecord(portId, categoryId, yearMonth) {
  const yearMonthDate = `${yearMonth}-01`;
  const policies = await Policy.findAll({
    where: {
      effectiveDate: { [Op.lte]: yearMonthDate },
      [Op.or]: [
        { expiryDate: null },
        { expiryDate: { [Op.gte]: yearMonthDate } },
      ],
      status: "生效中",
    },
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

  const matchedPolicyIds = [];
  for (const policy of policies) {
    const portIds = policy.ports.map((p) => p.id);
    const categoryIds = policy.categories.map((c) => c.id);
    if (portIds.includes(portId) && categoryIds.includes(categoryId)) {
      matchedPolicyIds.push(policy.id);
    }
  }
  return matchedPolicyIds;
}

async function autoTagRecord(recordId, portId, categoryId, yearMonth) {
  try {
    const matchedPolicyIds = await matchPoliciesForRecord(
      portId,
      categoryId,
      yearMonth,
    );
    if (matchedPolicyIds.length > 0) {
      const bulkData = matchedPolicyIds.map((policyId) => ({
        importRecordId: recordId,
        policyId,
      }));
      await ImportRecordPolicy.bulkCreate(bulkData, { ignoreDuplicates: true });
    }
    return matchedPolicyIds;
  } catch (e) {
    console.error("[AutoTag] Error:", e.message);
    return [];
  }
}

router.get("/", async (req, res) => {
  try {
    const {
      portId,
      categoryId,
      yearMonth,
      startMonth,
      endMonth,
      sourceCountry,
      includeSuspended = "false",
      policyId,
      includePolicies = "false",
      page = 1,
      pageSize = 20,
    } = req.query;

    const where = {};
    if (portId) where.portId = portId;
    if (categoryId) where.categoryId = categoryId;

    if (yearMonth) {
      where.yearMonth = yearMonth;
    } else if (startMonth || endMonth) {
      const ymWhere = {};
      if (startMonth) ymWhere[Op.gte] = startMonth;
      if (endMonth) ymWhere[Op.lte] = endMonth;
      where.yearMonth = ymWhere;
    }

    if (policyId) {
      const hitRecordIds = await ImportRecordPolicy.findAll({
        where: { policyId },
        attributes: ["importRecordId"],
      });
      const ids = hitRecordIds.map((r) => r.importRecordId);
      where.id = { [Op.in]: ids.length > 0 ? ids : [-1] };
    }

    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const limit = parseInt(pageSize);

    const categoryInclude = buildCategoryInclude({
      includeSuspended,
      sourceCountry,
      attributes: ["id", "name", "sourceCountry", "status", "suspensionDate"],
    });

    const portInclude = {
      model: Port,
      as: "port",
      attributes: ["id", "name", "type"],
    };

    const includeArr = [portInclude, categoryInclude];
    if (includePolicies === "true") {
      includeArr.push({
        model: Policy,
        as: "matchedPolicies",
        attributes: [
          "id",
          "name",
          "type",
          "status",
          "effectiveDate",
          "expiryDate",
        ],
        through: { attributes: ["matchedAt"] },
      });
    }

    const { count, rows } = await ImportRecord.findAndCountAll({
      where,
      include: includeArr,
      subQuery: false,
      offset,
      limit,
      order: [
        ["yearMonth", "DESC"],
        ["portId", "ASC"],
      ],
    });

    const records = await Promise.all(
      rows.map(async (r) => {
        const json = r.toJSON();
        if (json.category) {
          const statusAtMonth = await getStatusAtYearMonth(
            json.categoryId,
            json.yearMonth,
          );
          json.category.statusAtMonth = statusAtMonth;
        }
        return json;
      }),
    );

    res.json({
      code: 0,
      message: "success",
      data: {
        list: records,
        total: count,
        page: parseInt(page),
        pageSize: parseInt(pageSize),
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const record = await ImportRecord.findByPk(req.params.id, {
      include: [
        { model: Port, as: "port" },
        { model: FruitCategory, as: "category" },
        {
          model: Policy,
          as: "matchedPolicies",
          attributes: [
            "id",
            "name",
            "type",
            "status",
            "effectiveDate",
            "expiryDate",
          ],
          through: { attributes: ["matchedAt"] },
        },
      ],
    });
    if (!record) {
      return res.status(404).json({ code: 1, message: "记录不存在" });
    }

    const json = record.toJSON();
    if (json.category) {
      const statusAtMonth = await getStatusAtYearMonth(
        json.categoryId,
        json.yearMonth,
      );
      json.category.statusAtMonth = statusAtMonth;
    }

    res.json({ code: 0, message: "success", data: json });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post("/", async (req, res) => {
  try {
    const {
      portId,
      categoryId,
      yearMonth,
      quantity,
      value,
      batchCount,
      remarks,
    } = req.body;

    if (!portId || !categoryId || !yearMonth) {
      return res
        .status(400)
        .json({ code: 1, message: "口岸、品类、年月为必填项" });
    }

    if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res.status(400).json({ code: 1, message: "年月格式应为YYYY-MM" });
    }

    const port = await Port.findByPk(portId);
    if (!port) {
      return res.status(400).json({ code: 1, message: "指定的口岸不存在" });
    }

    const category = await FruitCategory.findByPk(categoryId);
    if (!category) {
      return res.status(400).json({ code: 1, message: "指定的品类不存在" });
    }

    const statusAtMonth = await getStatusAtYearMonth(categoryId, yearMonth);
    if (!statusAtMonth || statusAtMonth.status !== "已准入") {
      const statusName = statusAtMonth ? statusAtMonth.status : "未知";
      return res.status(400).json({
        code: 1,
        message: `该品类在 ${yearMonth} 时状态为"${statusName}"，不可记录该月份进口数据`,
      });
    }

    const applicablePortIds = category.applicablePortIds || [];
    if (!applicablePortIds.includes(parseInt(portId))) {
      return res
        .status(400)
        .json({ code: 1, message: "该品类不适用于指定口岸" });
    }

    const existing = await ImportRecord.findOne({
      where: { portId, categoryId, yearMonth },
    });
    if (existing) {
      return res.status(400).json({
        code: 1,
        message: "该口岸该品类该月份已有记录，请使用更新接口",
      });
    }

    const record = await ImportRecord.create({
      portId,
      categoryId,
      yearMonth,
      quantity: quantity || 0,
      value: value || 0,
      batchCount: batchCount || 0,
      remarks,
    });

    const matchedPolicies = await autoTagRecord(
      record.id,
      portId,
      categoryId,
      yearMonth,
    );

    const result = await ImportRecord.findByPk(record.id, {
      include: [
        { model: Port, as: "port", attributes: ["id", "name", "type"] },
        {
          model: FruitCategory,
          as: "category",
          attributes: ["id", "name", "sourceCountry", "status"],
        },
        {
          model: Policy,
          as: "matchedPolicies",
          attributes: ["id", "name", "type", "status", "effectiveDate"],
          through: { attributes: ["matchedAt"] },
        },
      ],
    });

    res.json({
      code: 0,
      message: "创建成功",
      data: {
        ...result.toJSON(),
        _matchedPolicyCount: matchedPolicies.length,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const record = await ImportRecord.findByPk(req.params.id);
    if (!record) {
      return res.status(404).json({ code: 1, message: "记录不存在" });
    }

    const { quantity, value, batchCount, remarks } = req.body;
    const updateData = {};

    if (quantity !== undefined) updateData.quantity = quantity;
    if (value !== undefined) updateData.value = value;
    if (batchCount !== undefined) updateData.batchCount = batchCount;
    if (remarks !== undefined) updateData.remarks = remarks;

    await record.update(updateData);
    res.json({ code: 0, message: "更新成功", data: record.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const record = await ImportRecord.findByPk(req.params.id);
    if (!record) {
      return res.status(404).json({ code: 1, message: "记录不存在" });
    }

    await ImportRecordPolicy.destroy({ where: { importRecordId: record.id } });
    await record.destroy();
    res.json({ code: 0, message: "删除成功" });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post("/batch", async (req, res) => {
  try {
    const { records } = req.body;
    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ code: 1, message: "请提供记录数组" });
    }

    const created = [];
    const errors = [];

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      try {
        if (!rec.portId || !rec.categoryId || !rec.yearMonth) {
          errors.push({ index: i, message: "口岸、品类、年月为必填项" });
          continue;
        }

        const category = await FruitCategory.findByPk(rec.categoryId);
        if (!category) {
          errors.push({ index: i, message: "品类不存在" });
          continue;
        }

        const statusAtMonth = await getStatusAtYearMonth(
          rec.categoryId,
          rec.yearMonth,
        );
        if (!statusAtMonth || statusAtMonth.status !== "已准入") {
          const statusName = statusAtMonth ? statusAtMonth.status : "未知";
          errors.push({
            index: i,
            message: `品类在 ${rec.yearMonth} 时状态为"${statusName}"，不可记录`,
          });
          continue;
        }

        const existing = await ImportRecord.findOne({
          where: {
            portId: rec.portId,
            categoryId: rec.categoryId,
            yearMonth: rec.yearMonth,
          },
        });

        if (existing) {
          await existing.update({
            quantity: rec.quantity || 0,
            value: rec.value || 0,
            batchCount: rec.batchCount || 0,
            remarks: rec.remarks,
          });
          created.push({ index: i, id: existing.id, action: "updated" });
        } else {
          const newRec = await ImportRecord.create({
            portId: rec.portId,
            categoryId: rec.categoryId,
            yearMonth: rec.yearMonth,
            quantity: rec.quantity || 0,
            value: rec.value || 0,
            batchCount: rec.batchCount || 0,
            remarks: rec.remarks,
          });

          const matched = await autoTagRecord(
            newRec.id,
            rec.portId,
            rec.categoryId,
            rec.yearMonth,
          );

          created.push({
            index: i,
            id: newRec.id,
            action: "created",
            matchedPolicies: matched.length,
          });
        }
      } catch (e) {
        errors.push({ index: i, message: e.message });
      }
    }

    res.json({
      code: errors.length > 0 ? 1 : 0,
      message: errors.length > 0 ? "部分记录处理失败" : "批量处理成功",
      data: {
        success: created.length,
        failed: errors.length,
        details: created,
        errors,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

module.exports = router;
