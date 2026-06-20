const express = require('express');
const router = express.Router();
const FruitCategory = require('../models/FruitCategory');
const Port = require('../models/Port');
const sequelize = require('../config/database');
const { Op } = require('sequelize');

router.get('/', async (req, res) => {
  try {
    const { name, sourceCountry, status, portId, page = 1, pageSize = 20 } = req.query;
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
      order: [['id', 'ASC']]
    });

    let categories = rows.map(c => c.toJSON());
    
    if (portId) {
      const pid = parseInt(portId);
      categories = categories.filter(cat => 
        Array.isArray(cat.applicablePortIds) && cat.applicablePortIds.includes(pid)
      );
    }

    res.json({
      code: 0,
      message: 'success',
      data: {
        list: categories,
        total: count,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/countries', async (req, res) => {
  try {
    const countries = await FruitCategory.findAll({
      attributes: ['sourceCountry', [sequelize.fn('COUNT', sequelize.col('id')), 'categoryCount']],
      group: ['sourceCountry'],
      order: [[sequelize.fn('COUNT', sequelize.col('id')), 'DESC']]
    });
    res.json({
      code: 0,
      message: 'success',
      data: countries.map(c => ({
        country: c.sourceCountry,
        categoryCount: parseInt(c.dataValues.categoryCount)
      }))
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: '品类不存在' });
    }

    const catJson = category.toJSON();
    const ports = await Port.findAll({
      where: {
        id: { [Op.in]: catJson.applicablePortIds || [] }
      }
    });

    res.json({
      code: 0,
      message: 'success',
      data: {
        ...catJson,
        applicablePorts: ports.map(p => ({ id: p.id, name: p.name, type: p.type }))
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/:id/ports', async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: '品类不存在' });
    }

    const portIds = category.applicablePortIds || [];
    const ports = await Port.findAll({
      where: { id: { [Op.in]: portIds } },
      order: [['id', 'ASC']]
    });

    res.json({
      code: 0,
      message: 'success',
      data: {
        category: { id: category.id, name: category.name, sourceCountry: category.sourceCountry },
        ports: ports.map(p => p.toJSON()),
        total: ports.length
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const {
      name, scientificName, sourceCountry, customsPolicy,
      firstApprovalDate, applicablePortIds, status,
      suspensionReason, suspensionDate, description
    } = req.body;

    if (!name || !sourceCountry || !applicablePortIds) {
      return res.status(400).json({ code: 1, message: '名称、来源国、适用口岸为必填项' });
    }

    const validStatuses = ['拟备案', '已准入', '暂停'];
    const finalStatus = status || '拟备案';
    if (!validStatuses.includes(finalStatus)) {
      return res.status(400).json({ code: 1, message: '状态值不合法' });
    }

    if (finalStatus === '已准入' && !firstApprovalDate) {
      return res.status(400).json({ code: 1, message: '已准入品类必须填写首次准入日期' });
    }

    const category = await FruitCategory.create({
      name,
      scientificName,
      sourceCountry,
      customsPolicy,
      firstApprovalDate,
      applicablePortIds: Array.isArray(applicablePortIds) ? JSON.stringify(applicablePortIds) : JSON.stringify(applicablePortIds || []),
      status: finalStatus,
      suspensionReason: finalStatus === '暂停' ? suspensionReason : null,
      suspensionDate: finalStatus === '暂停' ? suspensionDate : null,
      description
    });

    res.json({ code: 0, message: '创建成功', data: category.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: '品类不存在' });
    }

    const {
      name, scientificName, sourceCountry, customsPolicy,
      firstApprovalDate, applicablePortIds, status,
      suspensionReason, suspensionDate, description
    } = req.body;

    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (scientificName !== undefined) updateData.scientificName = scientificName;
    if (sourceCountry !== undefined) updateData.sourceCountry = sourceCountry;
    if (customsPolicy !== undefined) updateData.customsPolicy = customsPolicy;
    if (firstApprovalDate !== undefined) updateData.firstApprovalDate = firstApprovalDate;
    if (applicablePortIds !== undefined) {
      updateData.applicablePortIds = Array.isArray(applicablePortIds) 
        ? JSON.stringify(applicablePortIds) 
        : JSON.stringify(applicablePortIds || []);
    }
    
    if (status !== undefined) {
      const validStatuses = ['拟备案', '已准入', '暂停'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ code: 1, message: '状态值不合法' });
      }
      updateData.status = status;
      
      if (status === '暂停') {
        updateData.suspensionReason = suspensionReason || category.suspensionReason;
        updateData.suspensionDate = suspensionDate || category.suspensionDate;
      } else if (status !== '暂停') {
        updateData.suspensionReason = null;
        updateData.suspensionDate = null;
      }
    }
    
    if (description !== undefined) updateData.description = description;

    await category.update(updateData);
    res.json({ code: 0, message: '更新成功', data: category.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.patch('/:id/status', async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: '品类不存在' });
    }

    const { status, suspensionReason, suspensionDate } = req.body;
    const validStatuses = ['拟备案', '已准入', '暂停'];
    
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ code: 1, message: '状态值不合法' });
    }

    if (status === '暂停' && !suspensionReason) {
      return res.status(400).json({ code: 1, message: '暂停状态必须填写暂停原因' });
    }

    const updateData = { status };
    if (status === '暂停') {
      updateData.suspensionReason = suspensionReason;
      updateData.suspensionDate = suspensionDate || new Date().toISOString().split('T')[0];
    } else {
      updateData.suspensionReason = null;
      updateData.suspensionDate = null;
    }

    await category.update(updateData);
    res.json({ code: 0, message: `状态已更新为${status}`, data: category.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const category = await FruitCategory.findByPk(req.params.id);
    if (!category) {
      return res.status(404).json({ code: 1, message: '品类不存在' });
    }

    await category.destroy();
    res.json({ code: 0, message: '删除成功' });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

module.exports = router;
