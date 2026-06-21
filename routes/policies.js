const express = require("express");
const router = express.Router();
const { Op } = require("sequelize");
const Policy = require("../models/Policy");
const Port = require("../models/Port");
const FruitCategory = require("../models/FruitCategory");
const PolicyPort = require("../models/PolicyPort");
const PolicyCategory = require("../models/PolicyCategory");
const ImportRecordPolicy = require("../models/ImportRecordPolicy");
const ImportRecord = require("../models/ImportRecord");
const { getStatusAtDate } = require("../utils/categoryStatus");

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

router.get("/", async (req, res) => {
  try {
    const {
      type,
      status,
      impactLevel,
      keyword,
      page = 1,
      pageSize = 20,
    } = req.query;
    const where = {};

    if (type) where.type = type;
    if (status) where.status = status;
    if (impactLevel) where.impactLevel = impactLevel;
    if (keyword) {
      where[Op.or] = [
        { name: { [Op.like]: `%${keyword}%` } },
        { documentNumber: { [Op.like]: `%${keyword}%` } },
        { description: { [Op.like]: `%${keyword}%` } },
      ];
    }

    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const limit = parseInt(pageSize);

    const { count, rows } = await Policy.findAndCountAll({
      where,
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
      offset,
      limit,
      order: [["effectiveDate", "DESC"]],
    });

    const policiesWithStatus = await Promise.all(
      rows.map(async (policy) => {
        const json = policy.toJSON();
        if (json.categories && policy.effectiveDate) {
          json.categories = await Promise.all(
            json.categories.map(async (cat) => {
              const statusAtEffective = await getStatusAtDate(
                cat.id,
                policy.effectiveDate,
              );
              return {
                ...cat,
                statusAtEffective,
              };
            }),
          );
        }
        return json;
      }),
    );

    res.json({
      code: 0,
      message: "success",
      data: {
        list: policiesWithStatus,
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
    const policy = await Policy.findByPk(req.params.id, {
      include: [
        {
          model: Port,
          as: "ports",
          attributes: ["id", "name", "type", "location"],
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

    const hitCount = await ImportRecordPolicy.count({
      where: { policyId: policy.id },
    });

    const policyJson = policy.toJSON();
    if (policyJson.categories && policy.effectiveDate) {
      policyJson.categories = await Promise.all(
        policyJson.categories.map(async (cat) => {
          const statusAtEffective = await getStatusAtDate(
            cat.id,
            policy.effectiveDate,
          );
          return {
            ...cat,
            statusAtEffective,
          };
        }),
      );
    }

    res.json({
      code: 0,
      message: "success",
      data: {
        ...policyJson,
        hitRecordCount: hitCount,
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
      type,
      documentNumber,
      description,
      effectiveDate,
      expiryDate,
      status,
      impactLevel,
      portIds,
      categoryIds,
    } = req.body;

    if (!name || !effectiveDate) {
      return res
        .status(400)
        .json({ code: 1, message: "政策名称和生效日期为必填项" });
    }

    const validTypes = [
      "暂停进口",
      "限制进口",
      "加强检疫",
      "恢复进口",
      "临时管控",
      "其他",
    ];
    if (type && !validTypes.includes(type)) {
      return res.status(400).json({ code: 1, message: "政策类型不合法" });
    }

    const validStatuses = ["生效中", "已到期", "已撤销"];
    const finalStatus = status || "生效中";
    if (!validStatuses.includes(finalStatus)) {
      return res.status(400).json({ code: 1, message: "政策状态不合法" });
    }

    const policy = await Policy.create({
      name,
      type: type || "其他",
      documentNumber,
      description,
      effectiveDate,
      expiryDate: expiryDate || null,
      status: finalStatus,
      impactLevel: impactLevel || "中",
    });

    if (Array.isArray(portIds) && portIds.length > 0) {
      await policy.setPorts(portIds);
    }
    if (Array.isArray(categoryIds) && categoryIds.length > 0) {
      await policy.setCategories(categoryIds);
    }

    const result = await Policy.findByPk(policy.id, {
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
          attributes: ["id", "name", "sourceCountry"],
          through: { attributes: [] },
        },
      ],
    });

    res.json({ code: 0, message: "创建成功", data: result.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const policy = await Policy.findByPk(req.params.id);
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    const {
      name,
      type,
      documentNumber,
      description,
      effectiveDate,
      expiryDate,
      status,
      impactLevel,
      revokedDate,
      portIds,
      categoryIds,
    } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (type !== undefined) updateData.type = type;
    if (documentNumber !== undefined)
      updateData.documentNumber = documentNumber;
    if (description !== undefined) updateData.description = description;
    if (effectiveDate !== undefined) updateData.effectiveDate = effectiveDate;
    if (expiryDate !== undefined) updateData.expiryDate = expiryDate;
    if (impactLevel !== undefined) updateData.impactLevel = impactLevel;
    if (revokedDate !== undefined) updateData.revokedDate = revokedDate;

    if (status !== undefined) {
      const validStatuses = ["生效中", "已到期", "已撤销"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ code: 1, message: "政策状态不合法" });
      }
      updateData.status = status;
      if (status === "已撤销" && !revokedDate) {
        updateData.revokedDate = new Date().toISOString().split("T")[0];
      }
    }

    await policy.update(updateData);

    if (portIds !== undefined) {
      await policy.setPorts(Array.isArray(portIds) ? portIds : []);
    }
    if (categoryIds !== undefined) {
      await policy.setCategories(Array.isArray(categoryIds) ? categoryIds : []);
    }

    const result = await Policy.findByPk(policy.id, {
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
          attributes: ["id", "name", "sourceCountry"],
          through: { attributes: [] },
        },
      ],
    });

    res.json({ code: 0, message: "更新成功", data: result.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.patch("/:id/status", async (req, res) => {
  try {
    const policy = await Policy.findByPk(req.params.id);
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    const { status, revokedDate } = req.body;
    const validStatuses = ["生效中", "已到期", "已撤销"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ code: 1, message: "政策状态不合法" });
    }

    const updateData = { status };
    if (status === "已撤销") {
      updateData.revokedDate =
        revokedDate || new Date().toISOString().split("T")[0];
    }

    await policy.update(updateData);
    res.json({
      code: 0,
      message: `政策状态已更新为${status}`,
      data: policy.toJSON(),
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const policy = await Policy.findByPk(req.params.id);
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    await PolicyPort.destroy({ where: { policyId: policy.id } });
    await PolicyCategory.destroy({ where: { policyId: policy.id } });
    await ImportRecordPolicy.destroy({ where: { policyId: policy.id } });
    await policy.destroy();

    res.json({ code: 0, message: "删除成功" });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post("/:id/ports", async (req, res) => {
  try {
    const policy = await Policy.findByPk(req.params.id);
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    const { portIds } = req.body;
    if (!Array.isArray(portIds) || portIds.length === 0) {
      return res.status(400).json({ code: 1, message: "请提供口岸ID数组" });
    }

    await policy.setPorts(portIds);

    const result = await Policy.findByPk(policy.id, {
      include: [
        {
          model: Port,
          as: "ports",
          attributes: ["id", "name", "type"],
          through: { attributes: [] },
        },
      ],
    });

    res.json({ code: 0, message: "口岸关联更新成功", data: result.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post("/:id/categories", async (req, res) => {
  try {
    const policy = await Policy.findByPk(req.params.id);
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    const { categoryIds } = req.body;
    if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
      return res.status(400).json({ code: 1, message: "请提供品类ID数组" });
    }

    await policy.setCategories(categoryIds);

    const result = await Policy.findByPk(policy.id, {
      include: [
        {
          model: FruitCategory,
          as: "categories",
          attributes: ["id", "name", "sourceCountry"],
          through: { attributes: [] },
        },
      ],
    });

    res.json({ code: 0, message: "品类关联更新成功", data: result.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get("/:id/hit-records", async (req, res) => {
  try {
    const policy = await Policy.findByPk(req.params.id);
    if (!policy) {
      return res.status(404).json({ code: 1, message: "政策不存在" });
    }

    const { page = 1, pageSize = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const limit = parseInt(pageSize);

    const recordIds = await ImportRecordPolicy.findAll({
      where: { policyId: policy.id },
      attributes: ["importRecordId"],
    });
    const ids = recordIds.map((r) => r.importRecordId);

    if (ids.length === 0) {
      return res.json({
        code: 0,
        message: "success",
        data: {
          list: [],
          total: 0,
          page: parseInt(page),
          pageSize: parseInt(pageSize),
        },
      });
    }

    const { count, rows } = await ImportRecord.findAndCountAll({
      where: { id: { [Op.in]: ids } },
      include: [
        { model: Port, as: "port", attributes: ["id", "name", "type"] },
        {
          model: FruitCategory,
          as: "category",
          attributes: ["id", "name", "sourceCountry", "status"],
        },
      ],
      offset,
      limit,
      order: [["yearMonth", "DESC"]],
    });

    res.json({
      code: 0,
      message: "success",
      data: {
        list: rows.map((r) => r.toJSON()),
        total: count,
        page: parseInt(page),
        pageSize: parseInt(pageSize),
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post("/match-record", async (req, res) => {
  try {
    const { portId, categoryId, yearMonth } = req.body;
    if (!portId || !categoryId || !yearMonth) {
      return res
        .status(400)
        .json({ code: 1, message: "口岸ID、品类ID和年月为必填项" });
    }

    const matchedPolicyIds = await matchPoliciesForRecord(
      portId,
      categoryId,
      yearMonth,
    );
    const policies = await Policy.findAll({
      where: { id: { [Op.in]: matchedPolicyIds } },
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
          attributes: ["id", "name"],
          through: { attributes: [] },
        },
      ],
    });

    res.json({
      code: 0,
      message: "success",
      data: {
        portId,
        categoryId,
        yearMonth,
        matchedCount: matchedPolicyIds.length,
        policies: policies.map((p) => p.toJSON()),
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post("/backfill-matching", async (req, res) => {
  try {
    const records = await ImportRecord.findAll();
    let matched = 0;

    for (const record of records) {
      const existing = await ImportRecordPolicy.findAll({
        where: { importRecordId: record.id },
      });
      if (existing.length > 0) continue;

      const policyIds = await matchPoliciesForRecord(
        record.portId,
        record.categoryId,
        record.yearMonth,
      );
      if (policyIds.length > 0) {
        const bulkData = policyIds.map((policyId) => ({
          importRecordId: record.id,
          policyId,
        }));
        await ImportRecordPolicy.bulkCreate(bulkData, {
          ignoreDuplicates: true,
        });
        matched++;
      }
    }

    res.json({
      code: 0,
      message: "回填完成",
      data: {
        totalRecords: records.length,
        matchedRecords: matched,
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

module.exports = { router, matchPoliciesForRecord };
