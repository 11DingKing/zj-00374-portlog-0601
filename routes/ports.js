const express = require('express');
const router = express.Router();
const Port = require('../models/Port');
const FruitCategory = require('../models/FruitCategory');
const { Op } = require('sequelize');

router.get('/', async (req, res) => {
  try {
    const { type, transportMode, keyword, page = 1, pageSize = 20 } = req.query;
    const where = {};
    
    if (type) where.type = type;
    if (keyword) {
      where[Op.or] = [
        { name: { [Op.like]: `%${keyword}%` } },
        { location: { [Op.like]: `%${keyword}%` } },
        { description: { [Op.like]: `%${keyword}%` } }
      ];
    }

    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const limit = parseInt(pageSize);

    const { count, rows } = await Port.findAndCountAll({
      where,
      offset,
      limit,
      order: [['id', 'ASC']]
    });

    let ports = rows.map(p => p.toJSON());
    if (transportMode) {
      ports = ports.filter(p => 
        Array.isArray(p.transportModes) && p.transportModes.includes(transportMode)
      );
    }

    res.json({
      code: 0,
      message: 'success',
      data: {
        list: ports,
        total: count,
        page: parseInt(page),
        pageSize: parseInt(pageSize)
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const port = await Port.findByPk(req.params.id);
    if (!port) {
      return res.status(404).json({ code: 1, message: '口岸不存在' });
    }
    res.json({ code: 0, message: 'success', data: port.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/:id/categories', async (req, res) => {
  try {
    const portId = parseInt(req.params.id);
    const { status } = req.query;
    const port = await Port.findByPk(portId);
    if (!port) {
      return res.status(404).json({ code: 1, message: '口岸不存在' });
    }

    const allCategories = await FruitCategory.findAll();
    const matched = allCategories.filter(cat => {
      const ids = cat.applicablePortIds || [];
      return ids.includes(portId) && (!status || cat.status === status);
    });

    res.json({
      code: 0,
      message: 'success',
      data: {
        port: port.toJSON(),
        categories: matched.map(c => c.toJSON()),
        total: matched.length
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const { name, type, transportModes, location, description } = req.body;
    
    if (!name || !type || !transportModes) {
      return res.status(400).json({ code: 1, message: '名称、类型、运输方式为必填项' });
    }

    const existing = await Port.findOne({ where: { name } });
    if (existing) {
      return res.status(400).json({ code: 1, message: '该口岸名称已存在' });
    }

    const port = await Port.create({
      name,
      type,
      transportModes: Array.isArray(transportModes) ? JSON.stringify(transportModes) : transportModes,
      location,
      description
    });

    res.json({ code: 0, message: '创建成功', data: port.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const port = await Port.findByPk(req.params.id);
    if (!port) {
      return res.status(404).json({ code: 1, message: '口岸不存在' });
    }

    const { name, type, transportModes, location, description } = req.body;
    
    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (type !== undefined) updateData.type = type;
    if (transportModes !== undefined) {
      updateData.transportModes = Array.isArray(transportModes) ? JSON.stringify(transportModes) : transportModes;
    }
    if (location !== undefined) updateData.location = location;
    if (description !== undefined) updateData.description = description;

    await port.update(updateData);
    res.json({ code: 0, message: '更新成功', data: port.toJSON() });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const port = await Port.findByPk(req.params.id);
    if (!port) {
      return res.status(404).json({ code: 1, message: '口岸不存在' });
    }

    await port.destroy();
    res.json({ code: 0, message: '删除成功' });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

module.exports = router;
