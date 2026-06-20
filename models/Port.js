const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Port = sequelize.define('Port', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  name: {
    type: DataTypes.STRING(100),
    allowNull: false,
    unique: true,
    comment: '口岸名称'
  },
  type: {
    type: DataTypes.ENUM('公路', '铁路', '水运', '航空', '铁路公路联运', '水铁联运'),
    allowNull: false,
    comment: '口岸类型'
  },
  transportModes: {
    type: DataTypes.JSON,
    allowNull: false,
    comment: '覆盖的运输方式，数组格式：["公路","铁路"]',
    get() {
      const rawValue = this.getDataValue('transportModes');
      if (typeof rawValue === 'string') {
        try {
          return JSON.parse(rawValue);
        } catch (e) {
          return rawValue;
        }
      }
      return rawValue;
    },
    set(value) {
      if (Array.isArray(value)) {
        this.setDataValue('transportModes', JSON.stringify(value));
      } else {
        this.setDataValue('transportModes', value);
      }
    }
  },
  location: {
    type: DataTypes.STRING(200),
    comment: '口岸所在地'
  },
  description: {
    type: DataTypes.TEXT,
    comment: '备注说明'
  }
}, {
  tableName: 'ports',
  comment: '对外开放口岸表'
});

module.exports = Port;
